import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

const statuses = ["new", "reviewing", "quoted", "accepted", "in_progress", "completed", "cancelled"] as const;

export async function PATCH(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "merchant" && profile?.role !== "admin") return NextResponse.json({ error: "صلاحية التاجر أو الإدارة مطلوبة" }, { status: 403 });
  const body = await request.json().catch(() => null) as { requestId?: string; status?: string; tailoringPrice?: number | null; fabricCost?: number | null; additionalServices?: number | null; deliveryFee?: number | null; quoteNotes?: string | null; estimatedCompletionDate?: string | null; tailorId?: string | null; appointmentAt?: string | null } | null;
  if (typeof body?.requestId !== "string" || !body.requestId || !statuses.includes(body.status as typeof statuses[number])) return NextResponse.json({ error: "رقم الطلب أو الحالة غير صالح" }, { status: 400 });
  const price = body.tailoringPrice === null || body.tailoringPrice === undefined ? null : Number(body.tailoringPrice);
  const fabricCost = body.fabricCost === null || body.fabricCost === undefined ? null : Number(body.fabricCost);
  const additionalServices = body.additionalServices === null || body.additionalServices === undefined ? 0 : Number(body.additionalServices);
  const deliveryFee = body.deliveryFee === null || body.deliveryFee === undefined ? 0 : Number(body.deliveryFee);
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1_000_000)) return NextResponse.json({ error: "سعر التفصيل غير صالح" }, { status: 400 });
  if (fabricCost !== null && (!Number.isFinite(fabricCost) || fabricCost < 0 || fabricCost > 1_000_000) || !Number.isFinite(additionalServices) || additionalServices < 0 || additionalServices > 1_000_000 || !Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 1_000_000) return NextResponse.json({ error: "تفاصيل عرض السعر غير صالحة" }, { status: 400 });
  const total = price === null && fabricCost === null ? null : Number(fabricCost || 0) + Number(price || 0) + additionalServices + deliveryFee;
  const appointmentAt = body.appointmentAt ? new Date(body.appointmentAt) : null;
  if (appointmentAt && Number.isNaN(appointmentAt.getTime())) return NextResponse.json({ error: "الموعد غير صالح" }, { status: 400 });
  let tailorId: string | null | undefined = undefined;
  if (body.tailorId !== undefined) {
    if (body.tailorId === null || body.tailorId === "") tailorId = null;
    else {
      const { data: tailor } = await supabase.from("tailors").select("id").eq("id", String(body.tailorId)).eq("active", true).maybeSingle();
      if (!tailor) return NextResponse.json({ error: "الخيّاطة المختارة غير متاحة" }, { status: 409 });
      tailorId = tailor.id;
    }
  }
  const { data: requestRow } = await supabase.from("tailoring_requests").select("id,user_id").eq("id", body.requestId).maybeSingle();
  if (!requestRow) return NextResponse.json({ error: "طلب التفصيل غير موجود" }, { status: 404 });
  const update: Record<string, unknown> = { status: body.status, tailoring_price_egp: price, fabric_cost_egp: fabricCost, additional_services_egp: additionalServices, delivery_fee_egp: deliveryFee, quote_total_egp: total, quote_notes: body.quoteNotes ? String(body.quoteNotes).slice(0, 1000) : null, estimated_completion_date: body.estimatedCompletionDate || null, appointment_at: appointmentAt ? appointmentAt.toISOString() : body.appointmentAt === null ? null : undefined, tailor_id: tailorId, quoted_at: total === null ? null : new Date().toISOString(), quote_status: total === null ? "pending" : "pending" };
  Object.keys(update).forEach((key) => update[key] === undefined && delete update[key]);
  const { error } = await supabase.from("tailoring_requests").update(update).eq("id", body.requestId);
  if (error) return NextResponse.json({ error: "تعذر تحديث طلب التفصيل" }, { status: 503 });
  if (requestRow.user_id) await supabase.from("notifications").insert({ user_id: requestRow.user_id, title: total !== null ? "عرض سعر جديد لطلب التفصيل" : "تحديث على طلب التفصيل", body: `طلب ${body.requestId.slice(0, 8)} أصبح: ${body.status}${total !== null ? ` · الإجمالي المقترح ${total.toLocaleString("ar-EG")} ج.م` : ""}` });
  await supabase.from("audit_logs").insert({ actor_id: user.id, action: "tailoring_request.updated", entity_type: "tailoring_request", entity_id: body.requestId, metadata: { status: body.status, tailoringPrice: price, fabricCost, additionalServices, deliveryFee, total, tailorId: tailorId ?? null } });
  return NextResponse.json({ updated: true, status: body.status, tailoringPrice: price, quoteTotal: total });
}
