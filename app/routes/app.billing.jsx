import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import { PLAN_FIRST, PLAN_BASIC, PLAN_PRO } from "../shopify.server";
import prisma from "../db.server";
import { Page, Layout, Card, BlockStack, Text, Button, InlineGrid, Badge, Box } from "@shopify/polaris";

export const loader = async ({ request }) => {
  const { session, billing } = await authenticate.admin(request);
  
  let activePlan = "none";
  try {
    const billingCheck = await billing.check({
      plans: [PLAN_FIRST, PLAN_BASIC, PLAN_PRO],
      isTest: false,
    });

    if (billingCheck.hasActivePayment) {
      if (billingCheck.appSubscriptions.some(sub => sub.name === PLAN_PRO)) {
        activePlan = "pro";
      } else if (billingCheck.appSubscriptions.some(sub => sub.name === PLAN_BASIC)) {
        activePlan = "basic";
      } else if (billingCheck.oneTimePurchases.some(p => p.name === PLAN_FIRST)) {
        activePlan = "first";
      }
    }
  } catch (error) {
    console.error("Billing check error:", error);
  }

  await prisma.shopSettings.upsert({
    where: { shop: session.shop },
    create: { shop: session.shop, currentPlan: activePlan },
    update: { currentPlan: activePlan },
  });

  return json({ currentPlan: activePlan });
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
  } catch (e) {
    // Ignore
  }

  if (plan === "first") {
    if (billingCheck?.hasActivePayment && billingCheck?.appSubscriptions?.length > 0) {
      await billing.cancel({
        subscriptionId: billingCheck.appSubscriptions[0].id,
        isTest: false,
        prorate: true,
      });
    }

    const hasFirst = billingCheck?.oneTimePurchases?.some(p => p.name === PLAN_FIRST);
    if (hasFirst) {
      await prisma.shopSettings.update({
        where: { shop: session.shop },
        data: { currentPlan: "first" },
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
  const { currentPlan } = useLoaderData();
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
                Current Plan: <Badge tone="success">{currentPlan === "none" ? "NONE" : currentPlan.toUpperCase()}</Badge>
              </Text>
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
                      disabled={currentPlan === "first"} 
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
                      disabled={currentPlan === "basic"}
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
                      disabled={currentPlan === "pro"}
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
