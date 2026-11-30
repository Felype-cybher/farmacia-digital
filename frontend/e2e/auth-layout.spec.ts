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

const criticalStock = {
  id: 301,
  quantidade: 2,
  quantidade_minima: 5,
  data_vencimento: null,
  medicamentos: { nome: "Medicamento Layout E2E", ativo: true },
};

async function mockBackend(page: Page, options?: { loginFails?: boolean }) {
  await page.route("**/auth/v1/token**", (route) => {
    if (options?.loginFails) {
      return route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: "invalid_grant",
          error_description: "Invalid login credentials",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: "playwright-access-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: "playwright-refresh-token",
        user,
      }),
    });
  });
  await page.route("**/auth/v1/user**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) }),
  );
  await page.route("**/auth/v1/logout**", (route) =>
    route.fulfill({ status: 204, body: "" }),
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
  await page.route("**/rest/v1/estoque**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([criticalStock]),
    }),
  );
  await page.route("**/rest/v1/historico**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
}

test("mostra erro de login simulado e alterna o tema", async ({ page }) => {
  await mockBackend(page, { loginFails: true });
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("pessoa@example.test");
  await page.getByLabel("Senha").fill("senha-ficticia");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("alert")).toContainText("Não foi possível fazer login");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole("button", { name: "Ativar modo escuro" }).click();
  await expect(page.getByRole("button", { name: "Ativar modo claro" })).toBeVisible();
});

test("entra no painel, mostra o alerta do layout e encerra a sessão", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill("senha-ficticia");
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "CAF - Central de Abastecimento Farmacêutico" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Estoque" })).toBeVisible();
  await expect(page.getByText("Usuário E2E").first()).toBeVisible();

  await page.getByRole("button", { name: "Notificações" }).click();
  await expect(page.getByText("Medicamento Layout E2E").last()).toBeVisible();
  await expect(page.getByText("Estoque Crítico: 2 un.").last()).toBeVisible();

  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: /Bem-vindo ao/ })).toBeVisible();
});

test("restaura uma sessão simulada e abre o painel sem novo login", async ({ page }) => {
  await mockBackend(page);
  await page.addInitScript((storedUser) => {
    const session = {
      access_token: "playwright-access-token",
      refresh_token: "playwright-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: storedUser,
    };
    localStorage.setItem("sb-127-auth-token", JSON.stringify(session));
  }, user);

  await page.goto("/app");
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "CAF - Central de Abastecimento Farmacêutico" })).toBeVisible();
  await expect(page.getByText("Usuário E2E").first()).toBeVisible();
});
