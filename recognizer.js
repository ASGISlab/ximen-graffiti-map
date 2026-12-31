// 街頭藝術辨識：CLIP 零樣本分類，全程在瀏覽器執行，照片不會上傳。
import {
  AutoTokenizer, AutoProcessor, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, RawImage,
} from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
import { loadImage, viewsOf } from "./views.js";

export const MODEL = "Xenova/clip-vit-base-patch32";
export const THRESHOLD = 0.5;       // 整張照片或環景視角的門檻
export const PART_THRESHOLD = 0.8;  // 局部畫面較容易誤判，門檻較高

// 每個提示詞對應一個類別；other 是用來排除的對照組。
const PROMPTS = {
  "a photo of a large colorful mural painted on a building wall": "mural",
  "a photo of a painted wall with cartoon characters, street art": "mural",
  "a photo of graffiti lettering spray painted on a wall": "graffiti",
  "a photo of graffiti tags and scribbles in an alley": "graffiti",
  "a photo of a sculpture or art installation outdoors": "installation",
  "a photo of an ordinary city street with buildings": "other",
  "a photo of shop signs and advertising billboards": "other",
  "a photo of a restaurant interior or storefront": "other",
  "a photo of food on a table": "other",
  "a photo of people in a room": "other",
  "a photo of a temple or a deity statue": "other",
  "a photo of a motorcycle or scooter": "other",
  "an aerial view of a city": "other",
  "a photo of a sign with printed text": "other",
  "a photo of trees and pavement": "other",
};
const LABELS = Object.values(PROMPTS);

function unitRows(tensor) {
  return tensor.tolist().map((row) => {
    const n = Math.hypot(...row);
    return row.map((x) => x / n);
  });
}

// 提示詞只需編碼一次，之後每張照片只跑影像模型。
let loading;
export function loadModel() {
  loading ??= (async () => {
    const [tokenizer, processor, text, vision] = await Promise.all([
      AutoTokenizer.from_pretrained(MODEL), AutoProcessor.from_pretrained(MODEL),
      CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: "q8" }),
      CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: "q8" }),
    ]);
    const { text_embeds } = await text(tokenizer(Object.keys(PROMPTS), { padding: true, truncation: true }));
    return { processor, vision, prompts: unitRows(text_embeds) };
  })().catch((e) => { loading = undefined; throw e; });
  return loading;
}

function score(image, prompts) {
  const logits = prompts.map((p) => 100 * p.reduce((s, x, i) => s + x * image[i], 0));
  const top = Math.max(...logits), exp = logits.map((l) => Math.exp(l - top)), sum = exp.reduce((a, b) => a + b);
  const scores = { mural: 0, graffiti: 0, installation: 0, other: 0 };
  exp.forEach((e, i) => { scores[LABELS[i]] += e / sum; });
  return scores;
}

const round = (n) => Math.round(n * 1000) / 1000;

export async function recognize(imageUrl, { isPano = false } = {}) {
  const { processor, vision, prompts } = await loadModel();
  const views = viewsOf(await loadImage(imageUrl), isPano);
  const { image_embeds } = await vision(await processor(views.map((v) => RawImage.fromCanvas(v.canvas))));
  const scored = unitRows(image_embeds).map((e, i) => {
    const scores = score(e, prompts), { yaw, part } = views[i], confidence = 1 - scores.other;
    // 局部畫面只用來找塗鴉與壁畫：裝置需要看到整體才判斷得準。
    const local = part && part !== "full";
    const type = ["mural", "graffiti", "installation"].reduce((a, b) => (scores[b] > scores[a] ? b : a));
    return { yaw, part, type, confidence, scores,
      hit: local ? confidence >= PART_THRESHOLD && type !== "installation" : confidence >= THRESHOLD };
  });
  const rank = (v) => (v.hit ? 1 : 0) + v.confidence;
  const best = scored.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  return {
    is_art: best.hit, type: best.type, confidence: round(best.confidence),
    ...(isPano ? { yaw: best.yaw } : { part: best.part }),
    views: scored.map((v) => ({ view: v.yaw ?? v.part, type: v.type, confidence: round(v.confidence) })),
  };
}
