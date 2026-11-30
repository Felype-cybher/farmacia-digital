import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./fixtures";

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
  id: 101,
  lote: "LOTE-CRITICO-E2E",
  quantidade: 2,
  quantidade_minima: 5,
  data_vencimento: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  medicamentos: { nome: "Medicamento crítico E2E", dosagem: "10 mg", ativo: true },
};

const reportHistory = {
  id: "report-e2e",
  created_at: "2026-11-26T14:30:00Z",
  tipo: "saida",
  quantidade: 3,
  destino_saida: "paciente",
  nome_destino: "=1+1",
  documento_destino: "123.456.789-00",
  telefone_destino: "11999990000",
  motivo_descarte: null,
  estoque: {
    lote: "LOTE-RELATORIO-E2E",
    data_vencimento: "2027-04-30",
    medicamentos: { nome: "Medicamento relatório E2E", dosagem: "500 mg" },
  },
};

const patientHistory = [
  {
    id: 201,
    created_at: "2026-11-26T14:30:00Z",
    quantidade: 2,
    nome_destino: "Paciente E2E",
    cpf_paciente: "123.456.789-00",
    estoque: { medicamentos: { nome: "Medicamento A E2E", dosagem: "10 mg" } },
  },
  {
    id: 202,
    created_at: "2026-11-25T14:30:00Z",
    quantidade: 1,
    nome_destino: "Paciente E2E",
    cpf_paciente: "123.456.789-00",
    estoque: { medicamentos: { nome: "Medicamento B E2E", dosagem: "20 mg" } },
  },
];

async function authenticateAndMockBackend(page: Page) {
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
  await page.route("**/rest/v1/estoque**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([criticalStock]),
    }),
  );
  await page.route("**/rest/v1/historico**", async (route) => {
    const select = new URL(route.request().url()).searchParams.get("select") ?? "";
    const rows = select.includes("cpf_paciente")
      ? patientHistory
      : [reportHistory];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(rows),
    });
  });

  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill("not-a-real-password");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test("exibe KPIs e detalhes do alerta de estoque crítico", async ({ page }) => {
  await authenticateAndMockBackend(page);

  const criticalKpi = page.getByRole("button", { name: /Estoque Crítico/ });
  await expect(criticalKpi).toContainText("1");
  await expect(
    page.getByRole("button", { name: /Próximos do Vencimento/ }),
  ).toContainText("1");
  await criticalKpi.click();

  const alertDialog = page.getByRole("dialog", { name: "Estoque Crítico" });
  await expect(alertDialog).toContainText("Medicamento crítico E2E");
  await expect(alertDialog).toContainText("LOTE-CRITICO-E2E");
});

test("agrupa retiradas por paciente e mostra o histórico", async ({ page }) => {
  await authenticateAndMockBackend(page);
  await page.getByRole("link", { name: "Pacientes" }).click();

  await page.getByLabel("Buscar paciente por nome ou CPF").fill("Paciente E2E");
  const patientButton = page.getByRole("button", { name: /Paciente E2E/ });
  await expect(patientButton).toContainText("2 retiradas");
  await expect(page.getByText("Medicamento A E2E — 10 mg")).toBeVisible();
  await expect(page.getByText("Medicamento B E2E — 20 mg")).toBeVisible();
});

test("filtra relatórios pelo próximo dia e baixa CSV protegido", async ({ page }) => {
  const historyRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/rest/v1/historico")) {
      historyRequests.push(request.url());
    }
  });
  await authenticateAndMockBackend(page);
  await page.getByRole("link", { name: "Relatórios" }).click();
  await expect(page.getByText("Medicamento relatório E2E")).toBeVisible();

  // Garante que o estado de carregamento terminou antes de interagir
  await expect(page.getByText("Carregando histórico...")).not.toBeVisible();

  await page.getByLabel("Data Início").fill("2026-11-20");
  await page.getByLabel("Data Fim").fill("2026-11-26");
  await expect.poll(() =>
    historyRequests.some((requestUrl) => {
      const filters = new URL(requestUrl).searchParams.getAll("created_at");
      return filters.includes("gte.2026-11-20")
        && filters.includes("lt.2026-11-27T00:00:00");
    }),
  ).toBe(true);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar Relatório" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^Relatorio_Movimentacoes_1_\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const csv = await readFile(filePath!, "utf8");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("\"'=1+1\"");
});