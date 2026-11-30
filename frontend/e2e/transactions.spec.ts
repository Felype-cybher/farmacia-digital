import { expect, test, type Page } from "@playwright/test";

const medication = {
  id: 10,
  nome: "Medicamento teste",
  dosagem: "500 mg",
  tipo: "Comprimido",
  ativo: true,
};

const availableLot = {
  id: 20,
  lote: "LOTE-TESTE",
  quantidade: 8,
  medicamentos: { ativo: true },
};

async function mockBackend(page: Page) {
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "playwright@example.test",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    aud: "authenticated",
    role: "authenticated",
    created_at: "2026-01-01T00:00:00Z",
  };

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
      body: JSON.stringify({
        id: user.id,
        full_name: "Usuário de teste",
        id_ubs: 1,
      }),
    }),
  );
  await page.route("**/rest/v1/medicamentos**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([medication]),
    }),
  );
  await page.route("**/rest/v1/historico**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    }),
  );
  await page.route("**/rest/v1/estoque**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([availableLot]),
    }),
  );

  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill("not-a-real-password");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("link", { name: "Movimentações" }).click();
  await expect(page.getByRole("heading", { name: "Movimentações" })).toBeVisible();
}

async function mockMovementRpc(
  page: Page,
  requests: Record<string, unknown>[],
  error?: { code: string; message: string },
) {
  await page.route("**/rest/v1/rpc/process_movement", async (route) => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>);

    if (error) {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ ...error, details: null, hint: null }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "null",
    });
  });
}

async function selectMedication(page: Page) {
  await page.getByRole("button", { name: "Buscar medicamento" }).click();
  await page.getByRole("button", { name: /Medicamento teste/ }).click();
}

test("bloqueia entrada sem medicamento e registra entrada válida", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await mockBackend(page);
  await mockMovementRpc(page, requests);

  await page.getByLabel("Quantidade").fill("3");
  await page.getByLabel("Data de Vencimento").fill("2030-12-31");
  await page.getByRole("button", { name: "Salvar Movimentação" }).click();
  await expect(page.getByText("Selecione um medicamento válido.")).toBeVisible();
  expect(requests).toHaveLength(0);

  await selectMedication(page);
  await expect(
    page.locator('#available-lots-inputs option[value="LOTE-TESTE"]'),
  ).toHaveCount(1);
  await page.getByLabel("Lote").fill("LOTE-TESTE");
  await expect(page.getByLabel("Lote")).toHaveValue("LOTE-TESTE");
  await page.getByRole("button", { name: "Salvar Movimentação" }).click();
  await expect(
    page.getByText("Movimentação registrada com sucesso!"),
  ).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    p_medicamento_id: 10,
    p_ubs_id: 1,
    p_tipo: "entrada",
    p_quantidade: 3,
    p_lote: "LOTE-TESTE",
  });
});

test("registra saída de lote para paciente com documento e CRM", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await mockBackend(page);
  await mockMovementRpc(page, requests);
  await selectMedication(page);

  await page.getByLabel("Tipo").selectOption("saida");
  await page.getByLabel("Lote").selectOption("20");
  await page.getByLabel("Quantidade").fill("2");
  await page.getByLabel("Destino da Saída").selectOption("paciente");
  await page.getByLabel("Nome do Paciente").fill("Paciente teste");
  await page.getByLabel("CPF ou Cartão SUS do Paciente").fill("12345678901");
  await page.getByLabel("CRM do Médico").fill("crm/ma 123");
  await page.getByRole("button", { name: "Salvar Movimentação" }).click();

  await expect(
    page.getByText("Movimentação registrada com sucesso!"),
  ).toBeVisible();
  expect(requests[0]).toMatchObject({
    p_medicamento_id: 10,
    p_tipo: "saida",
    p_quantidade: 2,
    p_lote: "LOTE-TESTE",
    p_id_estoque: 20,
    p_destino_saida: "paciente",
    p_nome_destino: "Paciente teste",
    p_documento: "123.456.789-01",
    p_crm_medico: "CRM/MA 123",
  });
});

test("mostra erro de saldo e mantém o foco do modal preso ao navegar", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await mockBackend(page);
  await mockMovementRpc(page, requests, {
    code: "P0001",
    message: "Saldo insuficiente",
  });

  await page.getByRole("button", { name: "Buscar medicamento" }).click();
  const search = page.getByRole("textbox", {
    name: "Buscar medicamento por nome, dosagem ou tipo",
  });
  const result = page.getByRole("button", { name: /Medicamento teste/ });
  await expect(search).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Fechar busca" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(result).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Buscar medicamento" }),
  ).toBeFocused();

  await selectMedication(page);
  await page.getByLabel("Tipo").selectOption("saida");
  await page.getByLabel("Lote").selectOption("20");
  await page.getByLabel("Quantidade").fill("99");
  await page.getByLabel("Destino da Saída").selectOption("descarte");
  await page.getByLabel("Motivo do Descarte").fill("Medicamento vencido");
  await page.getByRole("button", { name: "Salvar Movimentação" }).click();

  await expect(
    page.getByText("Saldo insuficiente para o lote selecionado."),
  ).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    p_medicamento_id: 10,
    p_id_estoque: 20,
    p_motivo_descarte: "Medicamento vencido",
  });
});