import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

async function adminContext() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, error: NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 }) };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return { supabase, user, error: NextResponse.json({ error: "صلاحية الإدارة مطلوبة" }, { status: 403 }) };
  return { supabase, user, error: null };
}

function parse(body: Record<string, unknown> | null) {
  const name = typeof body?.nameAr === "string" ? body.nameAr.trim().slice(0, 160) : "";
  const city = body?.city === "الإسكندرية" ? "الإسكندرية" : body?.city === "القاهرة" ? "القاهرة" : "";
  const district = typeof body?.district === "string" ? body.district.trim().slice(0, 100) : null;
  const specialties = Array.isArray(body?.specialties) ? body.specialties.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 80)).filter(Boolean).slice(0, 20) : [];
  const portfolio = Array.isArray(body?.portfolioUrls) ? body.portfolioUrls.filter((item): item is string => typeof item === "string" && item.startsWith("https://")).map((item) => item.slice(0, 1000)).slice(0, 10) : [];
  const rating = body?.rating === "" || body?.rating == null ? null : Number(body.rating);
  const reviewCount = body?.reviewCount === "" || body?.reviewCount == null ? 0 : Number(body.reviewCount);
  if (!name || !city || (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 5)) || !Number.isInteger(reviewCount) || reviewCount < 0) return null;
  let availability: unknown = body?.availability;
  if (typeof availability === "string") { try { availability = JSON.parse(availability); } catch { availability = null; } }
  if (!availability || typeof availability !== "object" || Array.isArray(availability)) availability = {};
  return { name_ar: name, city, district, bio_ar: typeof body?.bioAr === "string" ? body.bioAr.trim().slice(0, 1000) : null, specialties, portfolio_urls: portfolio, availability, rating, review_count: reviewCount, verified: body?.verified === true, active: body?.active !== false };
}

export async function GET() {
  const { supabase, error } = await adminContext();
  if (error) return error;
  const { data, error: readError } = await supabase.from("tailors").select("id,name_ar,city,district,bio_ar,specialties,portfolio_urls,availability,rating,review_count,verified,active,user_id,created_at").order("created_at", { ascending: false });
  if (readError) return NextResponse.json({ error: "تعذر تحميل ملفات الخيّاطات" }, { status: 503 });
  return NextResponse.json({ data: data || [] });
}

export async function POST(request: Request) {
  const { supabase, user, error } = await adminContext();
  if (error) return error;
  const parsed = parse(await request.json().catch(() => null));
  if (!parsed) return NextResponse.json({ error: "بيانات الخيّاطة غير صالحة" }, { status: 400 });
  const { data, error: insertError } = await supabase.from("tailors").insert(parsed).select("id,name_ar,city,district,bio_ar,specialties,portfolio_urls,availability,rating,review_count,verified,active,user_id,created_at").single();
  if (insertError || !data) return NextResponse.json({ error: "تعذر إنشاء ملف الخيّاطة" }, { status: 503 });
  await supabase.from("audit_logs").insert({ actor_id: user?.id, action: "tailor.created", entity_type: "tailor", entity_id: data.id, metadata: { name: data.name_ar } });
  return NextResponse.json({ data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { supabase, user, error } = await adminContext();
  if (error) return error;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "ملف الخيّاطة مطلوب" }, { status: 400 });
  const parsed = parse(body);
  if (!parsed) return NextResponse.json({ error: "بيانات الخيّاطة غير صالحة" }, { status: 400 });
  const { data, error: updateError } = await supabase.from("tailors").update(parsed).eq("id", id).select("id,name_ar,city,district,bio_ar,specialties,portfolio_urls,availability,rating,review_count,verified,active,user_id,created_at").single();
  if (updateError || !data) return NextResponse.json({ error: "تعذر تحديث ملف الخيّاطة" }, { status: 503 });
  await supabase.from("audit_logs").insert({ actor_id: user?.id, action: "tailor.updated", entity_type: "tailor", entity_id: id, metadata: { verified: parsed.verified, active: parsed.active } });
  return NextResponse.json({ data });
}

export async function DELETE(request: Request) {
  const { supabase, user, error } = await adminContext();
  if (error) return error;
  const body = await request.json().catch(() => null) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "ملف الخيّاطة مطلوب" }, { status: 400 });
  const { error: updateError } = await supabase.from("tailors").update({ active: false, verified: false }).eq("id", id);
  if (updateError) return NextResponse.json({ error: "تعذر إيقاف ملف الخيّاطة" }, { status: 503 });
  await supabase.from("audit_logs").insert({ actor_id: user?.id, action: "tailor.deactivated", entity_type: "tailor", entity_id: id });
  return NextResponse.json({ deactivated: true });
}
