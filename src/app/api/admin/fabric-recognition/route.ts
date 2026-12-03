import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { openAIResponses, OpenAIRequestError, parseOpenAIJson } from "@/lib/openai-server";

async function requireAdmin() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, response: NextResponse.json({ error: "تسجيل الدخول مطلوب" }, { status: 401 }) };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return { supabase, response: NextResponse.json({ error: "صلاحية الإدارة مطلوبة" }, { status: 403 }) };
  return { supabase, response: null };
}

export async function POST(request: Request) {
  const { supabase, response } = await requireAdmin();
  if (response) return response;
  const body = await request.json().catch(() => null) as { images?: string[] } | null;
  const images = body?.images;
  if (!Array.isArray(images) || images.length < 1 || images.length > 16) return NextResponse.json({ error: "اختاري من صورة واحدة إلى 16 صورة ليتم تحليلها معاً." }, { status: 400 });
  const storageBase = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/product-images/`;
  if (images.some((image) => typeof image !== "string" || image.length > 2000 || !image.startsWith(storageBase))) return NextResponse.json({ error: "ارفعي الصور إلى مخزن كتالوج الأقمشة قبل التحليل." }, { status: 400 });

  const model = process.env.OPENAI_VISION_MODEL || "gpt-4o-mini";
  try {
    const content = [
      { type: "input_text", text: `حللي كل الصور معاً باعتبارها مخزون أقمشة حقيقياً. ادمجي اللقطات التي تعرض نفس نوع القماش في مجموعة واحدة، ولا تخلطي ألوان أنواع مختلفة. الصور مرقمة حسب النص المرافق لكل صورة. استخدمي أسماء الملصقات الظاهرة إن أمكن، واكتبي اسماً وصفياً مؤقتاً عند الشك. استخرجي فقط الألوان الظاهرة فعلياً. لا تستنتجي الخامة أو السماكة أو التركيب الكيميائي يقيناً من الصورة؛ اذكري ملاحظات بصرية واحفظي الشك في confidence/review_note. اقترحي استخدامات خياطة مناسبة لما يظهر من الملمس والوزن، مع توضيح أنها اقتراحات وليست ضماناً. لا تخمني السعر أو المخزون. عدد الصور: ${images.length}.` },
      ...images.flatMap((image, index) => [{ type: "input_text", text: `الصورة رقم ${index + 1}` }, { type: "input_image", image_url: image, detail: "auto" }]),
    ];
    const result = await openAIResponses({
      model,
      input: [{ role: "system", content: "أنتِ خبيرة تصنيف أقمشة للكتالوج. افصلي بين المشاهدة والاستنتاج، وكوني متحفظة. لا تختلقي ألواناً أو أسماء تجارية أو معلومات مخزون." }, { role: "user", content }],
      text: { format: { type: "json_schema", name: "fabric_catalog_analysis", strict: true, schema: { type: "object", additionalProperties: false, properties: { fabrics: { type: "array", items: { type: "object", additionalProperties: false, properties: { name_ar: { type: "string" }, name_en: { type: "string" }, category: { type: "string" }, description_ar: { type: "string" }, texture_observation: { type: "string" }, confidence: { type: "string", enum: ["low", "medium", "high"] }, review_note: { type: "string" }, source_image_indices: { type: "array", items: { type: "integer" } }, colors: { type: "array", items: { type: "object", additionalProperties: false, properties: { name_ar: { type: "string" }, name_en: { type: "string" }, source_image_indices: { type: "array", items: { type: "integer" } } }, required: ["name_ar", "name_en", "source_image_indices"] } }, suitable_garments: { type: "array", items: { type: "object", additionalProperties: false, properties: { name_ar: { type: "string" }, name_en: { type: "string" }, description_ar: { type: "string" } }, required: ["name_ar", "name_en", "description_ar"] } } }, required: ["name_ar", "name_en", "category", "description_ar", "texture_observation", "confidence", "review_note", "source_image_indices", "colors", "suitable_garments"] } } }, required: ["fabrics"] } } },
      max_output_tokens: 3500,
    });
    const parsed = parseOpenAIJson(result.output_text);
    const validIndices = (value: unknown) => Array.isArray(value) ? value.filter((index): index is number => Number.isInteger(index) && index >= 1 && index <= images.length) : [];
    const fabrics = Array.isArray(parsed.fabrics) ? parsed.fabrics.slice(0, 30).map((item) => {
      const fabric = item as Record<string, unknown>;
      const indices = validIndices(fabric.source_image_indices);
      const colors = Array.isArray(fabric.colors) ? fabric.colors.slice(0, 30).map((raw) => {
        const color = raw as Record<string, unknown>;
        return { name_ar: String(color.name_ar || "لون يحتاج مراجعة").slice(0, 80), name_en: String(color.name_en || "Needs review").slice(0, 80), source_image_indices: validIndices(color.source_image_indices) };
      }) : [];
      const garments = Array.isArray(fabric.suitable_garments) ? fabric.suitable_garments.slice(0, 12).map((raw) => {
        const garment = raw as Record<string, unknown>;
        return { name_ar: String(garment.name_ar || "").slice(0, 80), name_en: String(garment.name_en || "").slice(0, 80), description_ar: String(garment.description_ar || "").slice(0, 240) };
      }) : [];
      return { name_ar: String(fabric.name_ar || "قماش يحتاج مراجعة").slice(0, 160), name_en: String(fabric.name_en || "Fabric needs review").slice(0, 160), category: String(fabric.category || "قماش").slice(0, 100), description_ar: String(fabric.description_ar || "").slice(0, 1000), texture_observation: String(fabric.texture_observation || "").slice(0, 400), confidence: ["low", "medium", "high"].includes(String(fabric.confidence)) ? fabric.confidence : "low", review_note: String(fabric.review_note || "راجعي الاسم والخامة والألوان قبل النشر.").slice(0, 400), source_image_indices: indices, colors, suitable_garments: garments };
    }).filter((fabric) => fabric.source_image_indices.length > 0) : [];
    if (!fabrics.length) return NextResponse.json({ error: "لم يمكن تصنيف الصور؛ جربي صوراً أوضح." }, { status: 422 });
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("ai_sessions").insert({ user_id: user?.id || null, input: { type: "fabric_catalog_recognition", image_count: images.length }, output: { fabric_count: fabrics.length }, model });
    return NextResponse.json({ configured: true, fabrics });
  } catch (caught) {
    const error = caught instanceof OpenAIRequestError ? caught : new OpenAIRequestError("تعذر تحليل مجموعة الصور.", 502);
    return NextResponse.json({ error: error.message, configured: error.status !== 501 }, { status: error.status });
  }
}
