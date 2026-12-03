import Link from "next/link";
import { connection } from "next/server";
import { BarChart3, Download, ShieldCheck } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import AuthRequiredState from "@/components/auth-required-state";

export default async function AdminReportsPage() {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <AuthRequiredState next="/admin/reports" />;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return <main dir="rtl" className="dashboard-shell dashboard-access"><div className="dashboard-access-card"><ShieldCheck aria-hidden="true" /><h1>الوصول مقيّد</h1><Link className="primary" href="/account">العودة إلى حسابي</Link></div></main>;
  const [{ data: orders }, { data: items }, { count: tailoringCount }, { count: customersCount }] = await Promise.all([
    supabase.from("orders").select("id,status,city,subtotal_egp,delivery_fee_egp,created_at").order("created_at", { ascending: false }),
    supabase.from("order_items").select("meters,unit_price_egp,fabric_products(name_ar,slug)"),
    supabase.from("tailoring_requests").select("id", { count: "exact", head: true }).in("status", ["accepted", "in_progress", "completed"]),
    supabase.from("profiles").select("id", { count: "exact", head: true }),
  ]);
  const rows = orders || [];
  const revenue = rows.filter((row) => !["cancelled", "returned"].includes(row.status)).reduce((sum, row) => sum + Number(row.subtotal_egp || 0), 0);
  const statuses = rows.reduce<Record<string, number>>((result, row) => { result[row.status] = (result[row.status] || 0) + 1; return result; }, {});
  const products = (items || []).reduce<Record<string, { name: string; meters: number; revenue: number }>>((result, item) => { const product = Array.isArray(item.fabric_products) ? item.fabric_products[0] : item.fabric_products; const key = product?.slug || "unknown"; const current = result[key] || { name: product?.name_ar || "منتج", meters: 0, revenue: 0 }; current.meters += Number(item.meters || 0); current.revenue += Number(item.meters || 0) * Number(item.unit_price_egp || 0); result[key] = current; return result; }, {});
  return <main dir="rtl" className="dashboard-shell"><header className="dashboard-header"><div><Link href="/admin" className="dashboard-inline-link">← لوحة الإدارة</Link><p className="eyebrow">صَالِح / التقارير</p><h1>التقارير التشغيلية</h1></div><div className="dashboard-header-actions"><a className="dashboard-inline-link" href="/api/admin/reports?format=csv"><Download aria-hidden="true" /> تصدير CSV</a><span className="live-badge"><ShieldCheck aria-hidden="true" /> بيانات مباشرة</span></div></header><section className="admin-products-content"><div className="admin-grid"><div className="admin-card"><BarChart3 aria-hidden="true" /><small>الطلبات</small><strong>{rows.length.toLocaleString("ar-EG")}</strong><span>كل الطلبات الحقيقية</span></div><div className="admin-card"><BarChart3 aria-hidden="true" /><small>المبيعات</small><strong>{revenue.toLocaleString("ar-EG")} ج.م</strong><span>بعد استبعاد الملغي والمرتجع</span></div><div className="admin-card"><ShieldCheck aria-hidden="true" /><small>العملاء</small><strong>{(customersCount || 0).toLocaleString("ar-EG")}</strong><span>حسابات مسجلة</span></div><div className="admin-card"><BarChart3 aria-hidden="true" /><small>التفصيل النشط</small><strong>{(tailoringCount || 0).toLocaleString("ar-EG")}</strong><span>طلبات مقبولة أو قيد التنفيذ</span></div></div><section className="dashboard-panel"><div className="panel-head"><div><p className="eyebrow">الحالة</p><h2>توزيع الطلبات</h2></div></div><div className="city-summary">{Object.entries(statuses).length ? Object.entries(statuses).map(([status, count]) => <div key={status}><strong>{count.toLocaleString("ar-EG")}</strong><span>{status}</span></div>) : <div className="dashboard-empty"><p>لا توجد طلبات حقيقية بعد.</p></div>}</div></section><section className="dashboard-panel"><div className="panel-head"><div><p className="eyebrow">الأداء</p><h2>الأقمشة الأكثر مبيعاً</h2></div></div>{Object.values(products).length ? <div className="dashboard-table-wrap"><table><thead><tr><th>القماش</th><th>الأمتار</th><th>قيمة المبيعات</th></tr></thead><tbody>{Object.values(products).sort((a, b) => b.revenue - a.revenue).slice(0, 20).map((product) => <tr key={product.name}><td><strong>{product.name}</strong></td><td>{product.meters.toLocaleString("ar-EG")} م</td><td>{product.revenue.toLocaleString("ar-EG")} ج.م</td></tr>)}</tbody></table></div> : <div className="dashboard-empty"><p>ستظهر المنتجات بعد تسجيل طلبات حقيقية.</p></div>}</section></section></main>;
}
