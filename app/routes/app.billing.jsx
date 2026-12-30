import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import { PLAN_FIRST, PLAN_BASIC, PLAN_PRO } from "../shopify.server";
import prisma from "../db.server";
import { Page, Layout, Card, BlockStack, Text, Button, InlineGrid, Badge, Box } from "@shopify/polaris";

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);

  let currentPlan = "none";
  let billingError = false;

  try {
    // Shopify is the source of truth. Do not use the database to determine the
    // plan displayed on this page.
    const response = await admin.graphql(`#graphql
      query CurrentAppInstallationBilling {
        currentAppInstallation {
          activeSubscriptions {
            id
            name
            status
            trialDays
            currentPeriodEnd
          }
          oneTimePurchases(first: 50) {
            edges {
              node {
                id
                name
                status
                createdAt
              }
            }
          }
        }
      }
    `);

    const payload = await response.json();
    if (payload.errors?.length) {
      throw new Error(payload.errors.map((error) => error.message).join("; "));
    }

    const installation = payload.data?.currentAppInstallation;
    if (!installation) {
      throw new Error("Shopify did not return the current app installation.");
    }

    const activeSubscriptions = (installation.activeSubscriptions ?? [])
      .filter((subscription) => subscription.status === "ACTIVE");
    const activeOneTimePurchases = (installation.oneTimePurchases?.edges ?? [])
      .map((edge) => edge.node)
      .filter((purchase) => purchase?.status === "ACTIVE");

    // Match the exact names configured in shopify.server.js when charges are
    // created. Trial subscriptions remain ACTIVE and are therefore included.
    if (activeSubscriptions.some((subscription) => [PLAN_PRO, "Pro Plan"].includes(subscription.name))) {
      currentPlan = "pro";
    } else if (activeSubscriptions.some((subscription) => [PLAN_BASIC, "Basic Plan"].includes(subscription.name))) {
      currentPlan = "basic";
    } else if (activeOneTimePurchases.some((purchase) => [PLAN_FIRST, "First Plan"].includes(purchase.name))) {
      currentPlan = "first";
    }

    // Keep the existing settings record in sync for other app areas, but never
    // read it as the authority for the Billing page.
    await prisma.shopSettings.upsert({
      where: { shop: session.shop },
      create: { shop: session.shop, currentPlan },
      update: { currentPlan },
    });
  } catch (error) {
    billingError = true;
    console.error("Live Shopify billing query failed:", error);
  }

  return json({ currentPlan: billingError ? null : currentPlan, billingError });
};

export const action = async ({ request }) => {
  const { session, billing } = await authenticate.admin(request);
  const formData = await request.formData();
  const plan = formData.get("plan");

  let billingCheck;
  try {
    billingCheck = await billing.check({
      plans: [PLAN_FIRST, PLAN_BASIC, PLAN_PRO],
      isTest: false,
    });
  } catch (error) {
    console.error("Billing check before plan change failed:", error);
  }

  const activeSubscriptions = (billingCheck?.appSubscriptions ?? [])
    .filter((subscription) => subscription.status === "ACTIVE");
  const activeOneTimePurchases = (billingCheck?.oneTimePurchases ?? [])
    .filter((purchase) => purchase.status === "ACTIVE");

  if (plan === "first") {
    const subscriptionToCancel = activeSubscriptions[0];
    if (subscriptionToCancel) {
      await billing.cancel({
        subscriptionId: subscriptionToCancel.id,
        isTest: false,
        prorate: true,
      });
    }

    const hasFirst = activeOneTimePurchases.some((purchase) => purchase.name === PLAN_FIRST);
    if (hasFirst) {
      await prisma.shopSettings.upsert({
        where: { shop: session.shop },
        create: { shop: session.shop, currentPlan: "first" },
        update: { currentPlan: "first" },
      });
      return redirect("/app/billing");
    }
  }

  let shopifyPlan = PLAN_FIRST;
  if (plan === "basic") shopifyPlan = PLAN_BASIC;
  if (plan === "pro") shopifyPlan = PLAN_PRO;

  const shopName = session.shop.split(".")[0];

  await billing.request({
    plan: shopifyPlan,
    isTest: false,
    returnUrl: `https://admin.shopify.com/store/${shopName}/apps/${process.env.SHOPIFY_API_KEY}/app/billing`,
  });

  return null;
};

export default function BillingPage() {
  const { currentPlan, billingError } = useLoaderData();
  const submit = useSubmit();
  const nav = useNavigation();

  const handleUpgrade = (plan) => {
    submit({ plan }, { method: "post" });
  };

  const isSubmitting = nav.state === "submitting";

  return (
    <Page title="Billing">
      <Layout>
        <Layout.Section>
          <BlockStack gap="500">
            <Box paddingBlockEnd="400">
              <Text variant="headingLg" as="h1">
                Current Plan: <Badge tone={billingError ? "critical" : "success"}>{billingError ? "UNAVAILABLE" : currentPlan === "none" ? "NONE" : currentPlan.toUpperCase()}</Badge>
              </Text>
              {billingError ? (
                <Text as="p" tone="critical">We couldn't verify your plan with Shopify. Please reload the page to try again.</Text>
              ) : null}
            </Box>
            <InlineGrid columns={{ xs: 1, sm: 3 }} gap="400">

              <Card>
                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                  <div style={{ flexGrow: 1 }}>
                    <BlockStack gap="200">
                      <Text variant="headingMd" as="h2">First</Text>
                      <Text variant="headingLg" as="p">$29 one-time</Text>
                      <Box paddingBlockStart="200">
                        <ul>
                          <li><Text as="p">3 social links only (FB, IG, TW)</Text></li>
                          <li><Text as="p">Minimal template only</Text></li>
                          <li><Text as="p">No custom colors</Text></li>
                        </ul>
                      </Box>
                    </BlockStack>
                  </div>
                  <div style={{ marginTop: "24px" }}>
                    <Button
                      fullWidth
                      disabled={billingError || currentPlan === "first"}
                      onClick={() => handleUpgrade("first")}
                      loading={isSubmitting && nav.formData?.get("plan") === "first"}
                    >
                      {currentPlan === "first" ? "Current Plan" : "Choose First"}
                    </Button>
                  </div>
                </div>
              </Card>

              <Card>
                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                  <div style={{ flexGrow: 1 }}>
                    <BlockStack gap="200">
                      <Text variant="headingMd" as="h2">Basic</Text>
                      <Text variant="headingLg" as="p">$59/mo</Text>
                      <Text as="p" tone="subdued">1 day free trial</Text>
                      <Box paddingBlockStart="200">
                        <ul>
                          <li><Text as="p">All 8 social links</Text></li>
                          <li><Text as="p">All 4 templates (including Glass)</Text></li>
                          <li><Text as="p">No custom colors</Text></li>
                        </ul>
                      </Box>
                    </BlockStack>
                  </div>
                  <div style={{ marginTop: "24px" }}>
                    <Button
                      fullWidth
                      primary={currentPlan !== "basic"}
                      disabled={billingError || currentPlan === "basic"}
                      onClick={() => handleUpgrade("basic")}
                      loading={isSubmitting && nav.formData?.get("plan") === "basic"}
                    >
                      {currentPlan === "basic" ? "Current Plan" : "Upgrade to Basic"}
                    </Button>
                  </div>
                </div>
              </Card>

              <Card>
                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                  <div style={{ flexGrow: 1 }}>
                    <BlockStack gap="200">
                      <Text variant="headingMd" as="h2">Pro</Text>
                      <Text variant="headingLg" as="p">$99/mo</Text>
                      <Text as="p" tone="subdued">1 day free trial</Text>
                      <Box paddingBlockStart="200">
                        <ul>
                          <li><Text as="p">All 8 social links</Text></li>
                          <li><Text as="p">All 4 templates (including Glass)</Text></li>
                          <li><Text as="p">Full color customization</Text></li>
                        </ul>
                      </Box>
                    </BlockStack>
                  </div>
                  <div style={{ marginTop: "24px" }}>
                    <Button
                      fullWidth
                      primary={currentPlan !== "pro"}
                      disabled={billingError || currentPlan === "pro"}
                      onClick={() => handleUpgrade("pro")}
                      loading={isSubmitting && nav.formData?.get("plan") === "pro"}
                    >
                      {currentPlan === "pro" ? "Current Plan" : "Upgrade to Pro"}
                    </Button>
                  </div>
                </div>
              </Card>

            </InlineGrid>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
