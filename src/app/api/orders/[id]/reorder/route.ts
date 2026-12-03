import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "الطلب غير صالح" }, { status: 400 });
  const { data: order } = await supabase.from("orders").select("id,order_items(product_id,meters,color)").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  const items = Array.isArray(order.order_items) ? order.order_items : [];
  const products = [];
  const unavailable: string[] = [];
  for (const item of items) {
    const { data: product } = await supabase.from("fabric_products").select("id,slug,name_ar,fabric_type,price_egp,offer_price_egp,width_cm,image_url,inventory(meters)").eq("id", item.product_id).eq("active", true).eq("verified", true).maybeSingle();
    const inventory = product && Array.isArray(product.inventory) ? Number(product.inventory[0]?.meters || 0) : 0;
    if (!product || inventory <= 0) { unavailable.push(String(item.product_id)); continue; }
    const meters = Math.min(Number(item.meters), inventory);
    products.push({ id: product.id, slug: product.slug, name: product.name_ar, type: product.fabric_type, price: Number(product.offer_price_egp || product.price_egp), stock: inventory, width: product.width_cm, image: product.image_url, color: item.color || "", meters });
  }
  if (!products.length) return NextResponse.json({ error: "كل الأقمشة في الطلب السابق غير متاحة حالياً", unavailable }, { status: 409 });
  return NextResponse.json({ data: products, unavailable });
}
