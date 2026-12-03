import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

async function admin() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, error: NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 }) };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return { supabase, error: NextResponse.json({ error: "صلاحية الإدارة مطلوبة" }, { status: 403 }) };
  return { supabase, error: null };
}

export async function GET(request: Request) {
  const { supabase, error } = await admin();
  if (error) return error;
  const url = new URL(request.url);
  const since = url.searchParams.get("since");
  const ordersQuery = supabase.from("orders").select("id,status,city,subtotal_egp,delivery_fee_egp,created_at").order("created_at", { ascending: false });
  const itemsQuery = supabase.from("order_items").select("meters,unit_price_egp,fabric_products(name_ar,slug)");
  const [{ data: orders, error: ordersError }, { data: items, error: itemsError }, { count: tailoringCount }, { count: customersCount }] = await Promise.all([
    since ? ordersQuery.gte("created_at", since) : ordersQuery,
    itemsQuery,
    supabase.from("tailoring_requests").select("id", { count: "exact", head: true }).in("status", ["accepted", "in_progress", "completed"]),
    supabase.from("profiles").select("id", { count: "exact", head: true }),
  ]);
  if (ordersError || itemsError) return NextResponse.json({ error: "تعذر بناء التقرير من البيانات الحالية" }, { status: 503 });
  const rows = orders || [];
  const revenue = rows.filter((row) => !["cancelled", "returned"].includes(row.status)).reduce((sum, row) => sum + Number(row.subtotal_egp || 0), 0);
  const deliveryRevenue = rows.filter((row) => !["cancelled", "returned"].includes(row.status)).reduce((sum, row) => sum + Number(row.delivery_fee_egp || 0), 0);
  const statusCounts = rows.reduce<Record<string, number>>((result, row) => { result[row.status] = (result[row.status] || 0) + 1; return result; }, {});
  const cityCounts = rows.reduce<Record<string, number>>((result, row) => { result[row.city] = (result[row.city] || 0) + 1; return result; }, {});
  const productMap = (items || []).reduce<Record<string, { name: string; slug: string; meters: number; revenue: number }>>((result, item) => { const product = Array.isArray(item.fabric_products) ? item.fabric_products[0] : item.fabric_products; const key = product?.slug || "unknown"; const current = result[key] || { name: product?.name_ar || "منتج", slug: key, meters: 0, revenue: 0 }; current.meters += Number(item.meters || 0); current.revenue += Number(item.meters || 0) * Number(item.unit_price_egp || 0); result[key] = current; return result; }, {});
  const report = { generatedAt: new Date().toISOString(), periodStart: since || null, summary: { orders: rows.length, revenue, deliveryRevenue, customers: customersCount || 0, activeTailoringRequests: tailoringCount || 0 }, statusCounts, cityCounts, products: Object.values(productMap).sort((a, b) => b.revenue - a.revenue).slice(0, 20) };
  if (url.searchParams.get("format") === "csv") {
    const csvRows: Array<Array<string | number>> = [["type", "label", "value", "secondary"], ["summary", "orders", report.summary.orders, ""], ["summary", "revenue_egp", report.summary.revenue, ""], ["summary", "delivery_revenue_egp", report.summary.deliveryRevenue, ""], ...Object.entries(statusCounts).map(([key, value]) => ["status", key, value, ""]), ...Object.entries(cityCounts).map(([key, value]) => ["city", key, value, ""]), ...report.products.map((product) => ["product", product.name, product.revenue, `${product.meters} meters`])];
    const csv = csvRows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename= saleh-report.csv" } });
  }
  return NextResponse.json(report);
}
