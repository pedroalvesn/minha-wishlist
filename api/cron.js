async function extractPrice(url) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-BR,pt;q=0.9'
      },
      redirect: 'follow'
    });
    if (!response.ok) return null;
    const html = await response.text();

    // Camada 1: JSON-LD
    const jsonLdMatches = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi) || [];
    for (const block of jsonLdMatches) {
      try {
        const parsed = JSON.parse(block.replace(/<script[^>]*>|<\/script>/gi, '').trim());
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          if (offer?.price) return Number(offer.price).toFixed(2).replace('.', ',');
        }
      } catch {}
    }

    // Camada 2: Meta tags
    const metaMatch = html.match(/<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([^"']+)["']/i);
    if (metaMatch) return Number(metaMatch[1]).toFixed(2).replace('.', ',');

    // Camada 3: Padrão R$
    const priceMatch = html.match(/R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2})/);
    if (priceMatch) return priceMatch[1];

    return null;
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  const { GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO } = process.env;
  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/produtos.json`;

  const headers = {
    'Authorization': `Bearer ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github.v3+json',
    'Content-Type': 'application/json'
  };

  try {
    // 1. Ler o produtos.json atual direto do GitHub
    const getRes = await fetch(apiUrl, { headers });
    const fileData = await getRes.json();
    const products = JSON.parse(Buffer.from(fileData.content, 'base64').toString('utf-8'));

    let changed = false;

    // 2. Atualizar preços em paralelo
    await Promise.all(products.map(async (item) => {
      if (!item.url) return;
      const newPrice = await extractPrice(item.url);
      if (newPrice && newPrice !== item.price) {
        item.price = newPrice;
        changed = true;
      }
    }));

    // 3. Só faz commit se algum preço mudou
    if (changed) {
      const contentBase64 = Buffer.from(JSON.stringify(products, null, 2)).toString('base64');
      await fetch(apiUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: 'Atualização automática de preços (Cron Job)',
          content: contentBase64,
          sha: fileData.sha
        })
      });
    }

    return res.status(200).json({ updated: changed, total: products.length });
  } catch (error) {
    return res.status(500).json({ error: 'Erro no Cron Job' });
  }
}