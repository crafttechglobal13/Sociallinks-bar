import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  const { topic, shop, session, payload } = await authenticate.webhook(request);

  if (!shop) {
    return new Response("Missing shop", { status: 400 });
  }

  console.log(`Received ${topic} webhook for ${shop}`);
  console.log("Payload:", payload);

  // Payload has customer details and orders requested
  // Provide the customer's data

  return new Response("Success", { status: 200 });
};
