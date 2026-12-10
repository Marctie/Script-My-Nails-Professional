// Cloudflare Worker: riceve dal sito pubblico (GitHub Pages) la scelta della
// cliente e scrive il file nella coda GitHub al posto suo, tenendo il vero
// token GitHub SOLO qui (variabile segreta del Worker, mai nel sorgente del
// sito). Cosi' il sito pubblico non contiene mai un token GitHub reale, e
// GitHub non lo revoca piu' automaticamente (il problema che risolve questo
// file).
//
// Variabili da impostare nel Worker (Cloudflare dashboard -> Settings ->
// Variables and Secrets):
//   GITHUB_TOKEN  (Secret)  -> il PAT fine-grained "Contents: read/write" sul repo
//   GITHUB_REPO   (variabile normale) -> es. "Marctie/Script-My-Nails-Professional"
//   GITHUB_BRANCH (variabile normale) -> es. "master"

const ALLOWED_ORIGIN = "*"; // sito statico su GitHub Pages: nessuna sessione/cookie da proteggere

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: corsHeaders() });
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: "JSON non valido" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders() },
      });
    }

    const { category, product_id, status, image_base64, image_mime } = body;
    if (!category || !product_id || !status) {
      return new Response(JSON.stringify({ ok: false, error: "campi mancanti" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders() },
      });
    }

    const payload = {
      category,
      product_id,
      status,
      image_base64: image_base64 || null,
      image_mime: image_mime || null,
      submitted_at: new Date().toISOString(),
    };

    const path = `queue/${category}_${product_id}_${Date.now()}.json`;
    const contentB64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));

    const ghResp = await fetch(
      `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`,
      {
        method: "PUT",
        headers: {
          Authorization: `token ${env.GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "mynails-live-worker",
        },
        body: JSON.stringify({
          message: `queue: ${category} ${product_id} (${status})`,
          content: contentB64,
          branch: env.GITHUB_BRANCH || "master",
        }),
      }
    );

    const ok = ghResp.ok;
    return new Response(JSON.stringify({ ok, status: ghResp.status }), {
      status: ok ? 200 : 502,
      headers: { "Content-Type": "application/json", ...corsHeaders() },
    });
  },
};
