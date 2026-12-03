import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 });
  const { data, error } = await supabase.from("tailoring_requests").select("id,status,customer_name,phone,city,district,address_line,height_cm,fabric_color,requested_meters,garment_type,details,reference_images,measurement_profile_id,appointment_at,appointment_note,quote_status,fabric_cost_egp,tailoring_price_egp,additional_services_egp,delivery_fee_egp,quote_total_egp,quote_notes,quoted_at,customer_response_at,estimated_completion_date,created_at,updated_at,tailor_id,tailors(name_ar,specialties)").eq("user_id", user.id).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "تعذر تحميل طلبات التفصيل" }, { status: 503 });
  return NextResponse.json({ data: data || [] });
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "سجّلي الدخول لحفظ طلب التفصيل ومتابعته" }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const required = ["customerName", "phone", "city", "district", "addressLine", "heightCm", "fabricColor", "requestedMeters", "garmentType", "details"];
  if (!body || required.some((key) => body[key] === undefined || body[key] === "")) return NextResponse.json({ error: "بيانات طلب التفصيل غير مكتملة" }, { status: 400 });
  const referenceInput = Array.isArray(body.referenceImages) ? body.referenceImages.slice(0, 5) : [];
  if (referenceInput.some((item) => typeof item !== "string")) return NextResponse.json({ error: "صور الإلهام غير صالحة" }, { status: 400 });
  if ((referenceInput as string[]).reduce((total, image) => total + image.length, 0) > 16_000_000) return NextResponse.json({ error: "إجمالي صور الإلهام أكبر من الحد المسموح" }, { status: 413 });
  const referenceImages: string[] = [];
  for (const image of referenceInput as string[]) {
    const dataUrl = image.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (dataUrl) {
      const bytes = Buffer.from(dataUrl[2], "base64");
      if (bytes.byteLength > 8 * 1024 * 1024) return NextResponse.json({ error: "حجم صورة الإلهام أكبر من 8MB" }, { status: 413 });
      const extension = dataUrl[1] === "image/jpeg" ? "jpg" : dataUrl[1].split("/")[1];
      const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("tailoring-references").upload(path, bytes, { contentType: dataUrl[1], upsert: false });
      if (uploadError) return NextResponse.json({ error: "تعذر تخزين صورة الإلهام بشكل آمن" }, { status: 503 });
      referenceImages.push(path);
    } else if (image.startsWith(`${user.id}/`) && !image.includes("..")) {
      referenceImages.push(image.slice(0, 400));
    } else {
      return NextResponse.json({ error: "صور الإلهام يجب أن تكون ملفات خاصة بحسابك" }, { status: 400 });
    }
  }
  if (referenceImages.reduce((total, image) => total + image.length, 0) > 12_000_000) return NextResponse.json({ error: "إجمالي صور الإلهام أكبر من الحد المسموح" }, { status: 413 });
  const height = Number(body.heightCm), meters = Number(body.requestedMeters);
  if (!Number.isInteger(height) || height < 80 || height > 250 || !Number.isFinite(meters) || meters <= 0) return NextResponse.json({ error: "الطول أو عدد الأمتار غير صالح" }, { status: 400 });
  if (!/^(01)[0-25][0-9]{8}$/.test(String(body.phone))) return NextResponse.json({ error: "رقم الموبايل المصري غير صالح" }, { status: 400 });
  const fabricSlug = body.fabricId ? String(body.fabricId) : null;
  if (fabricSlug) {
    const { data: fabric, error: fabricError } = await supabase
      .from("fabric_products")
      .select("slug")
      .eq("slug", fabricSlug)
      .eq("active", true)
      .eq("verified", true)
      .maybeSingle();
    if (fabricError || !fabric) return NextResponse.json({ error: "القماش المختار لم يعد متاحاً" }, { status: 409 });
  }
  let tailorId: string | null = null;
  if (body.tailorId) {
    const { data: tailor, error: tailorError } = await supabase
      .from("tailors")
      .select("id")
      .eq("id", String(body.tailorId))
      .eq("active", true)
      .eq("verified", true)
      .maybeSingle();
    if (tailorError || !tailor) return NextResponse.json({ error: "الخيّاطة المختارة لم تعد متاحة" }, { status: 409 });
    tailorId = tailor.id;
  }
  const measurementProfileId = body.measurementProfileId ? String(body.measurementProfileId) : null;
  if (measurementProfileId) {
    const { data: measurement } = await supabase.from("measurement_profiles").select("id").eq("id", measurementProfileId).eq("user_id", user.id).maybeSingle();
    if (!measurement) return NextResponse.json({ error: "ملف المقاسات المختار غير صالح" }, { status: 400 });
  }
  const appointmentAt = body.appointmentAt ? String(body.appointmentAt) : null;
  if (appointmentAt) {
    const appointmentDate = new Date(appointmentAt);
    if (Number.isNaN(appointmentDate.getTime()) || appointmentDate.getTime() < Date.now() + 60 * 60 * 1000) return NextResponse.json({ error: "اختاري موعداً مستقبلياً بساعة على الأقل" }, { status: 400 });
  }
  const { data, error } = await supabase.from("tailoring_requests").insert({ user_id: user.id, fabric_slug: fabricSlug, tailor_id: tailorId, order_id: null, details: String(body.details), customer_name: String(body.customerName), phone: String(body.phone), whatsapp: body.whatsapp ? String(body.whatsapp) : null, city: String(body.city), district: String(body.district), address_line: String(body.addressLine), height_cm: height, fabric_color: String(body.fabricColor), requested_meters: meters, garment_type: String(body.garmentType), reference_images: referenceImages, measurement_profile_id: measurementProfileId, appointment_at: appointmentAt, appointment_note: body.appointmentNote ? String(body.appointmentNote).slice(0, 500) : null }).select("id, status, created_at").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ request: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 });
  const body = await request.json().catch(() => null) as { requestId?: unknown; action?: unknown } | null;
  const requestId = typeof body?.requestId === "string" ? body.requestId : "";
  if (!requestId || !["accepted", "rejected"].includes(String(body?.action))) return NextResponse.json({ error: "الرد على العرض غير صالح" }, { status: 400 });
  const { data, error } = await supabase.rpc("respond_to_tailoring_quote", { p_request_id: requestId, p_response: String(body?.action) });
  if (error) {
    const message = error.message.includes("quote_not_available") ? "لا يوجد عرض سعر جاهز لهذا الطلب" : error.message.includes("request_not_found") ? "طلب التفصيل غير موجود" : "تعذر حفظ الرد على عرض السعر";
    return NextResponse.json({ error: message }, { status: error.message.includes("request_not_found") ? 404 : 409 });
  }
  const row = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({ updated: true, data: row });
}
