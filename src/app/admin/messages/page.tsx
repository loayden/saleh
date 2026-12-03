import Link from "next/link";
import { connection } from "next/server";
import { MessageCircle, ShieldCheck } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import AuthRequiredState from "@/components/auth-required-state";
import MessageCenter from "@/components/message-center";

export default async function AdminMessagesPage() {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <AuthRequiredState next="/admin/messages" />;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin" && profile?.role !== "merchant") return <main dir="rtl" className="dashboard-shell dashboard-access"><div className="dashboard-access-card"><ShieldCheck aria-hidden="true" /><h1>الوصول مقيّد</h1><Link className="primary" href="/account">العودة إلى حسابي</Link></div></main>;
  const { data } = await supabase.from("support_conversations").select("id,customer_id,subject,status,order_id,tailoring_request_id,created_at,updated_at").order("updated_at", { ascending: false });
  return <main dir="rtl" className="dashboard-shell"><header className="dashboard-header"><div><Link href="/admin" className="dashboard-inline-link">← لوحة الإدارة</Link><p className="eyebrow">صَالِح / خدمة العملاء</p><h1>رسائل العميلات</h1></div><span className="live-badge"><MessageCircle aria-hidden="true" /> بيانات مباشرة</span></header><section className="admin-products-content"><MessageCenter initial={(data || []) as never} currentUserId={user.id} staffMode /></section></main>;
}
