import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

async function merchantContext() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, role: null, error: NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 }) };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "merchant" && profile?.role !== "admin") return { supabase, role: null, error: NextResponse.json({ error: "صلاحية التاجر أو الإدارة مطلوبة" }, { status: 403 }) };
  return { supabase, role: profile.role, error: null };
}

function parseBody(body: Record<string, unknown> | null) {
  const nameAr = typeof body?.nameAr === "string" ? body.nameAr.trim() : "";
  const slug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const fabricType = typeof body?.fabricType === "string" ? body.fabricType.trim() : "";
  const price = Number(body?.priceEgp);
  const meters = Number(body?.meters);
  const width = body?.widthCm === "" || body?.widthCm == null ? null : Number(body.widthCm);
  const colors = Array.isArray(body?.colors) ? body.colors.filter((color): color is string => typeof color === "string").map((color) => color.trim()).filter(Boolean).slice(0, 20) : [];
  if (!nameAr || !/^[a-z0-9-]{2,100}$/.test(slug) || !fabricType || !Number.isFinite(price) || price < 0 || !Number.isFinite(meters) || meters < 0 || (width !== null && (!Number.isInteger(width) || width <= 0))) return null;
  const offerPrice = body?.offerPriceEgp === "" || body?.offerPriceEgp == null ? null : Number(body.offerPriceEgp);
  const weight = body?.weightGsm === "" || body?.weightGsm == null ? null : Number(body.weightGsm);
  if (offerPrice !== null && (!Number.isFinite(offerPrice) || offerPrice < 0 || offerPrice > price)) return null;
  if (weight !== null && (!Number.isFinite(weight) || weight <= 0)) return null;
  const galleryUrls = Array.isArray(body?.galleryUrls) ? body.galleryUrls.filter((url): url is string => typeof url === "string" && url.startsWith("https://")).slice(0, 20) : [];
  const garments = Array.isArray(body?.garmentInspirations) ? body.garmentInspirations.slice(0, 12) : [];
  const colorVariants = Array.isArray(body?.colorVariants) ? body.colorVariants.slice(0, 30).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object").map((item) => ({ name_ar: String(item.name_ar || "").trim().slice(0, 80), name_en: String(item.name_en || "").trim().slice(0, 80), meters: Number(item.meters || 0), image_url: typeof item.image_url === "string" && item.image_url.startsWith("https://") ? item.image_url.slice(0, 1000) : null })).filter((item) => item.name_ar && Number.isFinite(item.meters) && item.meters >= 0) : [];
  const aiReview = body?.aiReview && typeof body.aiReview === "object" && !Array.isArray(body.aiReview) ? body.aiReview : {};
  return { name_ar: nameAr.slice(0, 160), name_en: typeof body?.nameEn === "string" ? body.nameEn.trim().slice(0, 160) : null, slug, fabric_type: fabricType.slice(0, 100), price_egp: price, width_cm: width, colors, color_variants: colorVariants, note: typeof body?.note === "string" ? body.note.trim().slice(0, 1000) : null, feel: typeof body?.feel === "string" ? body.feel.trim().slice(0, 200) : null, image_url: typeof body?.imageUrl === "string" && body.imageUrl.startsWith("https://") ? body.imageUrl.trim().slice(0, 1000) : null, gallery_urls: galleryUrls, garment_inspirations: garments, ai_review: aiReview, is_new_arrival: body?.isNewArrival === true, is_best_seller: body?.isBestSeller === true, offer_price_egp: offerPrice, offer_ends_at: typeof body?.offerEndsAt === "string" && body.offerEndsAt ? body.offerEndsAt : null, material: typeof body?.material === "string" ? body.material.trim().slice(0, 160) : null, weight_gsm: weight, care_instructions: typeof body?.careInstructions === "string" ? body.careInstructions.trim().slice(0, 500) : null, delivery_note: typeof body?.deliveryNote === "string" ? body.deliveryNote.trim().slice(0, 500) : null, meters };
}

export async function POST(request: Request) {
  const { supabase, error } = await merchantContext();
  if (error) return error;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const product = parseBody(body);
  if (!product) return NextResponse.json({ error: "بيانات المنتج أو المخزون غير صالحة" }, { status: 400 });
  const normalize = (value: unknown) => typeof value === "string" ? value.toLocaleLowerCase().replace(/[\u064B-\u065F\u0670]/g, "").replace(/\s+/g, " ").trim() : "";
  const { data: existingProducts } = await supabase.from("fabric_products").select("name_ar,name_en,fabric_type").limit(1000);
  const duplicate = (existingProducts || []).some((existing) => normalize(existing.fabric_type) === normalize(product.fabric_type) && (normalize(existing.name_ar) === normalize(product.name_ar) || (product.name_en && normalize(existing.name_en) === normalize(product.name_en))));
  if (duplicate) return NextResponse.json({ error: "يوجد منتج بهذا الاسم والنوع بالفعل؛ راجعيه أو عدّلي بيانات المسودة لتفادي التكرار." }, { status: 409 });
  const totalMeters = product.color_variants.length ? product.color_variants.reduce((total, variant) => total + variant.meters, 0) : product.meters;
  const { data, error: insertError } = await supabase.from("fabric_products").insert({ name_ar: product.name_ar, name_en: product.name_en, slug: product.slug, fabric_type: product.fabric_type, price_egp: product.price_egp, width_cm: product.width_cm, colors: product.colors, color_variants: product.color_variants, note: product.note, feel: product.feel, image_url: product.image_url, gallery_urls: product.gallery_urls, garment_inspirations: product.garment_inspirations, ai_review: product.ai_review, is_new_arrival: product.is_new_arrival, is_best_seller: product.is_best_seller, offer_price_egp: product.offer_price_egp, offer_ends_at: product.offer_ends_at, material: product.material, weight_gsm: product.weight_gsm, care_instructions: product.care_instructions, delivery_note: product.delivery_note, verified: false, active: body?.draftOnly === true ? false : true }).select("id,slug").single();
  if (insertError || !data) return NextResponse.json({ error: insertError?.code === "23505" ? "هذا الرابط المختصر مستخدم بالفعل" : "تعذر إنشاء المنتج" }, { status: 409 });
  const { error: inventoryError } = await supabase.from("inventory").insert({ product_id: data.id, meters: totalMeters });
  if (inventoryError) { await supabase.from("fabric_products").delete().eq("id", data.id); return NextResponse.json({ error: "تعذر حفظ المخزون" }, { status: 503 }); }
  return NextResponse.json({ product: data, verified: false }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { supabase, role, error } = await merchantContext();
  if (error) return error;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const action = typeof body?.action === "string" ? body.action : "";
  if (!productId) return NextResponse.json({ error: "المنتج مطلوب" }, { status: 400 });
  if (action === "color-stock") {
    const color = typeof body?.color === "string" ? body.color.trim() : "";
    const meters = Number(body?.meters);
    if (!color || !Number.isFinite(meters) || meters < 0 || meters > 100000) return NextResponse.json({ error: "اللون أو المخزون غير صالح" }, { status: 400 });
    const { data, error: stockError } = await supabase.rpc("set_fabric_color_stock", { p_product_id: productId, p_color: color, p_meters: meters });
    return stockError ? NextResponse.json({ error: "تعذر تحديث مخزون اللون" }, { status: 503 }) : NextResponse.json({ updated: true, totalMeters: data });
  }
  if (action === "stock") {
    const meters = Number(body?.meters);
    if (!Number.isFinite(meters) || meters < 0 || meters > 100000) return NextResponse.json({ error: "المخزون غير صالح" }, { status: 400 });
    const { data: product } = await supabase.from("fabric_products").select("color_variants").eq("id", productId).maybeSingle();
    if (Array.isArray(product?.color_variants) && product.color_variants.length) return NextResponse.json({ error: "حدّثي مخزون كل لون من حقله المخصص" }, { status: 409 });
    const { data: previous } = await supabase.from("inventory").select("meters").eq("product_id", productId).maybeSingle();
    const { error: stockError } = await supabase.from("inventory").upsert({ product_id: productId, meters }, { onConflict: "product_id" });
    if (!stockError && meters > 0 && Number(previous?.meters || 0) <= 0) {
      const { data: waiters } = await supabase.from("waitlist_subscriptions").select("user_id,color").eq("product_id", productId);
      if (waiters?.length) await supabase.from("notifications").insert(waiters.map((waiter) => ({ user_id: waiter.user_id, title: "القماش رجع متاح", body: `اللون ${waiter.color || "المختار"} بقى متاح في الكتالوج.` })));
    }
    if (!stockError) await supabase.from("audit_logs").insert({ actor_id: (await supabase.auth.getUser()).data.user?.id || null, action: "product.stock_updated", entity_type: "fabric_product", entity_id: productId, metadata: { meters } });
    return stockError ? NextResponse.json({ error: "تعذر تحديث المخزون" }, { status: 503 }) : NextResponse.json({ updated: true });
  }
  if (["publish", "unpublish"].includes(action)) {
    if (action === "publish") {
      const { data: product } = await supabase.from("fabric_products").select("image_url,colors,inventory(meters)").eq("id", productId).maybeSingle();
      const inventory = product && (Array.isArray(product.inventory) ? product.inventory[0] : product.inventory);
      if (!product?.image_url || !Array.isArray(product.colors) || !product.colors.length || Number(inventory?.meters || 0) <= 0) return NextResponse.json({ error: "قبل النشر، أضيفي صورة فعلية وألواناً مؤكدة ومخزوناً متاحاً." }, { status: 409 });
    }
    const { error: statusError } = await supabase.from("fabric_products").update({ active: action === "publish" }).eq("id", productId);
    return statusError ? NextResponse.json({ error: "تعذر تحديث حالة النشر" }, { status: 503 }) : NextResponse.json({ updated: true, active: action === "publish" });
  }
  if (action === "verify" || action === "unverify") {
    if (role !== "admin") return NextResponse.json({ error: "توثيق المنتجات متاح للإدارة فقط" }, { status: 403 });
    const { error: verifyError } = await supabase.from("fabric_products").update({ verified: action === "verify" }).eq("id", productId);
    return verifyError ? NextResponse.json({ error: "تعذر تحديث التوثيق" }, { status: 503 }) : NextResponse.json({ updated: true, verified: action === "verify" });
  }
  const product = parseBody(body);
  if (!product) return NextResponse.json({ error: "بيانات المنتج غير صالحة" }, { status: 400 });
  const updates: Record<string, unknown> = { name_ar: product.name_ar, slug: product.slug, fabric_type: product.fabric_type, price_egp: product.price_egp, width_cm: product.width_cm, colors: product.colors, note: product.note, feel: product.feel, image_url: product.image_url, is_new_arrival: product.is_new_arrival, is_best_seller: product.is_best_seller, offer_price_egp: product.offer_price_egp, offer_ends_at: product.offer_ends_at, material: product.material, weight_gsm: product.weight_gsm, care_instructions: product.care_instructions, delivery_note: product.delivery_note };
  if (Object.hasOwn(body || {}, "nameEn")) updates.name_en = product.name_en;
  if (Object.hasOwn(body || {}, "galleryUrls")) updates.gallery_urls = product.gallery_urls;
  if (Object.hasOwn(body || {}, "garmentInspirations")) updates.garment_inspirations = product.garment_inspirations;
  if (Object.hasOwn(body || {}, "colorVariants")) updates.color_variants = product.color_variants;
  if (Object.hasOwn(body || {}, "aiReview")) updates.ai_review = product.ai_review;
  const { error: updateError } = await supabase.from("fabric_products").update(updates).eq("id", productId);
  if (updateError) return NextResponse.json({ error: "تعذر تحديث المنتج" }, { status: 503 });
  const totalMeters = product.color_variants.length ? product.color_variants.reduce((total, variant) => total + variant.meters, 0) : product.meters;
  const { error: stockError } = await supabase.from("inventory").upsert({ product_id: productId, meters: totalMeters }, { onConflict: "product_id" });
  if (stockError) return NextResponse.json({ error: "تم تحديث المنتج لكن تعذر تحديث المخزون" }, { status: 503 });
  return NextResponse.json({ updated: true });
}

export async function DELETE(request: Request) {
  const { supabase, error } = await merchantContext();
  if (error) return error;
  const body = await request.json().catch(() => null) as { productId?: string } | null;
  if (typeof body?.productId !== "string" || !body.productId) return NextResponse.json({ error: "المنتج مطلوب" }, { status: 400 });
  const { error: updateError } = await supabase.from("fabric_products").update({ active: false }).eq("id", body.productId);
  if (updateError) return NextResponse.json({ error: "تعذر إيقاف المنتج" }, { status: 503 });
  return NextResponse.json({ deactivated: true });
}
