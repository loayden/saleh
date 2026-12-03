import Link from "next/link";
import { connection } from "next/server";
import { Scissors } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import AuthRequiredState from "@/components/auth-required-state";
import TailoringRequestList from "@/components/tailoring-request-list";

export default async function TailoringRequestsPage() {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <AuthRequiredState next="/tailoring-requests" />;
  const { data } = await supabase.from("tailoring_requests").select("id,status,customer_name,city,district,height_cm,fabric_color,requested_meters,garment_type,details,measurement_profile_id,appointment_at,appointment_note,quote_status,fabric_cost_egp,tailoring_price_egp,additional_services_egp,delivery_fee_egp,quote_total_egp,quote_notes,quoted_at,customer_response_at,estimated_completion_date,created_at,tailors(name_ar,specialties)").eq("user_id", user.id).order("created_at", { ascending: false });
  return <main dir="rtl" className="account-page account-subpage"><Link href="/account">← العودة لحسابي</Link><p className="eyebrow">مساحتي / التفصيل</p><h1>طلبات التفصيل</h1><p className="account-subtitle">تابعي طلبات التصميم، الخيّاطة، الموعد، وتفاصيل عرض السعر من مكان واحد.</p>{data?.length ? <TailoringRequestList initial={(data || []) as never} /> : <div className="account-empty"><Scissors aria-hidden="true" /><h2>لسه مفيش طلبات تفصيل</h2><p>اختاري قماش من الكتالوج وابدئي تصميم قطعة تشبهك.</p><Link className="primary" href="/shop">اكتشفي الأقمشة ←</Link></div>}</main>;
}
