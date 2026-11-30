import { expect, test, type Page } from "@playwright/test";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "playwright@example.test",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  aud: "authenticated",
  role: "authenticated",
  created_at: "2026-01-01T00:00:00Z",
};

const inventoryRows = [
  {
    id: 501,
    lote: "LOTE-ESTOQUE-E2E",
    quantidade: 2,
    quantidade_minima: 5,
    data_vencimento: "2027-06-30",
    id_ubs: 1,
    id_medicamento: 701,
    medicamentos: {
      id: 701,
      nome: "Medicamento Estoque E2E",
      dosagem: "25 mg",
      tipo: "Comprimido",
      ativo: true,
    },
  },
];

const publicRows = [
  {
    quantidade: 6,
    medicamentos: {
      nome: "Medicamento Público E2E",
      dosagem: "10 mg",
      tipo: "Cápsula",
      ativo: true,
    },
    ubs: { nome_ubs: "UBS Simulada", endereco: "Rua Fictícia, 50" },
  },
  {
    quantidade: 4,
    medicamentos: {
      nome: "Medicamento Público E2E",
      dosagem: "10 mg",
      tipo: "Cápsula",
      ativo: true,
    },
    ubs: { nome_ubs: "UBS Alternativa", endereco: null },
  },
  {
    quantidade: 0,
    medicamentos: {
      nome: "Item Esgotado E2E",
      dosagem: "1 mg",
      tipo: "Xarope",
      ativo: true,
    },
    ubs: { nome_ubs: "UBS Sem Estoque", endereco: null },
  },
  {
    quantidade: 8,
    medicamentos: {
      nome: "Item Inativo E2E",
      dosagem: "5 mg",
      tipo: "Comprimido",
      ativo: false,
    },
    ubs: null,
  },
];

async function mockAuthenticatedSession(page: Page) {
  await page.route("**/auth/v1/token**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: "playwright-access-token",
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "playwright-refresh-token",
        user,
      }),
    }),
  );
  await page.route("**/rest/v1/profiles**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: user.id, full_name: "Usuário E2E", id_ubs: 1 }),
    }),
  );
  await page.route("**/rest/v1/notificacoes_lidas**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
}

test("consulta, filtra e abre o histórico do estoque autenticado", async ({ page }) => {
  await mockAuthenticatedSession(page);
  await page.route("**/rest/v1/estoque**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(inventoryRows),
    }),
  );
  await page.route("**/rest/v1/historico**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill("not-a-real-password");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("link", { name: "Estoque" }).click();
  await expect(page.getByRole("heading", { name: "Estoque" })).toBeVisible();
  await expect(page.getByText("Medicamento Estoque E2E")).toBeVisible();
  await expect(page.getByText("Estoque Crítico")).toBeVisible();

  await page.getByPlaceholder("Buscar medicamento").fill("não existe");
  await expect(page.getByText("Nenhum medicamento encontrado.")).toBeVisible();
  await page.getByPlaceholder("Buscar medicamento").clear();
  await page.getByRole("button", { name: "Ver histórico do lote" }).click();
  await expect(
    page.getByRole("dialog", { name: "Histórico de movimentações do lote" }),
  ).toContainText("Nenhuma movimentação registrada para este lote.");
});

test("consulta disponibilidade pública, filtra e envia feedback simulado", async ({ page }) => {
  const feedbackRequests: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/estoque**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(publicRows),
    }),
  );
  await page.route("**/rest/v1/feedbacks**", async (route) => {
    feedbackRequests.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 201, contentType: "application/json", body: "[]" });
  });

  await page.goto("/consulta");
  await expect(page.getByRole("heading", { name: "Consulta de Medicamentos" })).toBeVisible();
  await expect(page.getByText("Medicamento Público E2E")).toBeVisible();
  await expect(page.getByText("Disponível", { exact: true })).toBeVisible();
  await expect(page.getByText("Em falta temporária")).toBeVisible();
  await expect(page.getByText("Item Inativo E2E")).toHaveCount(0);

  await page.getByRole("button", { name: "Ver endereço de UBS Simulada" }).click();
  await expect(page.getByText("Rua Fictícia, 50")).toBeVisible();
  await page.getByPlaceholder("Buscar por nome ou dosagem...").fill("xarope");
  await expect(page.getByText("Item Esgotado E2E")).toBeVisible();
  await expect(page.getByText("Medicamento Público E2E")).toHaveCount(0);

  await page.getByRole("button", { name: "Não" }).click();
  await page.getByLabel("Seu nome (opcional)").fill("Pessoa de teste");
  await page.getByLabel("Deixe seu comentário ou sugestão").fill("Feedback fictício");
  await page.getByRole("button", { name: "Enviar Avaliação" }).click();
  await expect(page.getByText("Obrigado pela sua avaliação!")).toBeVisible();
  expect(feedbackRequests).toEqual([{
    util: false,
    nome: "Pessoa de teste",
    comentario: "Feedback fictício",
  }]);
});