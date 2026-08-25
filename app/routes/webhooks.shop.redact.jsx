import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  const { topic, shop, session, payload } = await authenticate.webhook(request);

  if (!shop) {
    return new Response("Missing shop", { status: 400 });
  }

  console.log(`Received ${topic} webhook for ${shop}`);
  console.log("Payload:", payload);

  // Payload has a shop_id and shop_domain
  // You can process the redaction request here

  return new Response("Success", { status: 200 });
};
