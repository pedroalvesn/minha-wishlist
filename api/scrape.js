export default async function handler(req, res) {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'URL obrigatória' });

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        'Accept': 'text/html,application/xhtml+xml'
      },
      redirect: 'follow'
    });

    const html = await response.text();
    let title = '';
    let image = '';
    let price = '';

    // Camada 1: Tentar extrair via JSON-LD (Schema.org/Product)
    const jsonLdMatches = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
    for (const block of jsonLdMatches) {
      try {
        const cleanJson = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
        const parsed = JSON.parse(cleanJson);
        const items = Array.isArray(parsed) ? parsed : [parsed];

        for (const item of items) {
          if (item['@type'] === 'Product' || item.offers) {
            if (!title && item.name) title = item.name;
            if (!image && item.image) {
              image = Array.isArray(item.image) ? item.image[0] : (item.image.url || item.image);
            }
            const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
            if (!price && offer?.price) {
              price = Number(offer.price).toFixed(2).replace('.', ',');
            }
          }
        }
      } catch {}
    }

    // Camada 2: Open Graph e Meta Tags
    const getMeta = (prop) => {
      const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i'))
        || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
      return m ? m[1] : '';
    };

    if (!title) title = getMeta('og:title') || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim();
    if (!image) image = getMeta('og:image') || getMeta('twitter:image');
    if (!price) {
      const metaPrice = getMeta('product:price:amount') || getMeta('og:price:amount');
      if (metaPrice) price = Number(metaPrice).toFixed(2).replace('.', ',');
    }

    // Camada 3: Fallback simples para padrão R$ no HTML
    if (!price) {
      const priceMatch = html.match(/R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2})/);
      if (priceMatch) price = priceMatch[1];
    }

    const blocked = response.status === 403 || response.status === 503 || /captcha|robot/i.test(title);

    return res.status(200).json({ title, image, price, blocked });
  } catch (error) {
    return res.status(500).json({ error: 'Falha ao acessar URL', blocked: true });
  }
}