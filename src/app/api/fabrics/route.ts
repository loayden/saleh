import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function GET(request: NextRequest) {
  if (request.nextUrl.search.length > 300) return NextResponse.json({ error: "معايير البحث طويلة جداً" }, { status: 400 });
  const query = request.nextUrl.searchParams.get("query")?.trim().toLowerCase() || "";
  const type = request.nextUrl.searchParams.get("type") || "";
  const availableOnly = request.nextUrl.searchParams.get("available") !== "false";
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.from("fabric_products").select("id,slug,name_ar,name_en,fabric_type,price_egp,width_cm,verified,active,image_url,gallery_urls,garment_inspirations,color_variants,colors,note,feel,is_new_arrival,is_best_seller,offer_price_egp,offer_ends_at,material,weight_gsm,care_instructions,delivery_note,created_at,inventory(meters)").eq("active", true).eq("verified", true).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const results = (data || []).map((fabric) => {
      const inventory = Array.isArray(fabric.inventory) ? fabric.inventory[0] : fabric.inventory;
      const offerActive = fabric.offer_price_egp != null && (!fabric.offer_ends_at || new Date(fabric.offer_ends_at).getTime() > Date.now());
      const colorVariants = Array.isArray(fabric.color_variants) ? fabric.color_variants : [];
      const availableColors = colorVariants.length ? colorVariants.map((variant) => variant.name_ar) : Array.isArray(fabric.colors) ? fabric.colors : [];
      return { id: fabric.id, slug: fabric.slug, name: fabric.name_ar, nameEn: fabric.name_en || null, type: fabric.fabric_type, price: Number(fabric.price_egp), salePrice: offerActive ? Number(fabric.offer_price_egp) : null, stock: Number(inventory?.meters || 0), width: fabric.width_cm, image: fabric.image_url || null, gallery: Array.isArray(fabric.gallery_urls) ? fabric.gallery_urls : [], inspirations: Array.isArray(fabric.garment_inspirations) ? fabric.garment_inspirations : [], colorVariants, colors: availableColors, note: fabric.note || null, feel: fabric.feel || null, material: fabric.material || null, weight: fabric.weight_gsm || null, care: fabric.care_instructions || null, deliveryNote: fabric.delivery_note || null, newArrival: Boolean(fabric.is_new_arrival), bestSeller: Boolean(fabric.is_best_seller), verified: Boolean(fabric.verified), createdAt: fabric.created_at };
    }).filter((fabric) => {
      const matchesQuery = !query || `${fabric.name} ${fabric.type}`.toLowerCase().includes(query);
      const matchesType = !type || fabric.type === type;
      const matchesAvailability = !availableOnly || fabric.stock > 0;
      return matchesQuery && matchesType && matchesAvailability;
    });
    return NextResponse.json({ data: results, meta: { live: true, count: results.length } });
  } catch {
    return NextResponse.json({ data: [], meta: { live: false, count: 0 }, error: "تعذر الوصول إلى كتالوج المنتجات" }, { status: 503 });
  }
}
