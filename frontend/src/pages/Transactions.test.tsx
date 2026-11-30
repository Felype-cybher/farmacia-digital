import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { supabase } from "@/lib/supabase";
import toast from "react-hot-toast";
import Transactions from "./Transactions";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  triggerInventoryReload: vi.fn(),
  preselectedMedId: null as string | null,
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => ({
    state: mocks.preselectedMedId
      ? { preselectedMedId: mocks.preselectedMedId }
      : null,
  }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    profile: { id_ubs: 1 },
    triggerInventoryReload: mocks.triggerInventoryReload,
  }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

const catalog = [
  { id: 10, nome: "Medicamento teste", dosagem: "500 mg", tipo: "Comprimido" },
];

const lots = [
  {
    id: 20,
    lote: "LOTE-TESTE",
    quantidade: 8,
    medicamentos: { ativo: true },
  },
];

function createQuery(data: unknown) {
  const response = { data, error: null };
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    gt: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => Promise.resolve(response)),
    then: (
      resolve: (value: typeof response) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(response).then(resolve, reject),
  };

  return query;
}

async function selectMedication() {
  fireEvent.click(screen.getByRole("button", { name: "Buscar medicamento" }));
  fireEvent.click(
    await screen.findByRole("button", { name: /Medicamento teste/ }),
  );
}

function fillEntryForm() {
  fireEvent.change(screen.getByLabelText("Quantidade"), {
    target: { value: "3" },
  });
  fireEvent.change(screen.getByLabelText("Lote"), {
    target: { value: "LOTE-TESTE" },
  });
  fireEvent.change(screen.getByLabelText("Data de Vencimento"), {
    target: { value: "2030-12-31" },
  });
}

describe("Transactions", () => {
  beforeEach(() => {
    mocks.preselectedMedId = null;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    mocks.from.mockImplementation((table: string) => {
      const dataByTable: Record<string, unknown> = {
        medicamentos: catalog,
        historico: [],
        estoque: lots,
      };

      return createQuery(dataByTable[table] ?? []);
    });
    mocks.rpc.mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    cleanup();
    toast.remove();
    vi.clearAllMocks();
    mocks.preselectedMedId = null;
  });

  it("carrega o catálogo e o histórico da UBS", async () => {
    render(<Transactions />);

    expect(await screen.findByText("Nenhuma movimentação encontrada.")).toBeInTheDocument();
    expect(supabase.from).toHaveBeenCalledWith("medicamentos");
    expect(supabase.from).toHaveBeenCalledWith("historico");

    fireEvent.click(screen.getByRole("button", { name: "Buscar medicamento" }));
    expect(
      await screen.findByRole("button", { name: /Medicamento teste/ }),
    ).toBeInTheDocument();
  });

  it("renderiza os campos do formulário com rótulos acessíveis", () => {
    render(<Transactions />);

    expect(screen.getByRole("combobox", { name: "Tipo" })).toBeInTheDocument();
    expect(
      screen.getByRole("spinbutton", { name: "Quantidade" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Data de Vencimento")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Buscar medicamento" }),
    ).toBeInTheDocument();
  });

  it("abre a busca e direciona o foco para o campo de pesquisa", async () => {
    render(<Transactions />);

    fireEvent.click(screen.getByRole("button", { name: "Buscar medicamento" }));

    const searchInput = screen.getByRole("textbox", {
      name: "Buscar medicamento por nome, dosagem ou tipo",
    });

    expect(
      screen.getByRole("dialog", { name: "Buscar medicamento" }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });
  });

  it("mantém o foco dentro do modal ao navegar com Tab e Shift+Tab", async () => {
    render(<Transactions />);

    fireEvent.click(screen.getByRole("button", { name: "Buscar medicamento" }));

    const searchInput = screen.getByRole("textbox", {
      name: "Buscar medicamento por nome, dosagem ou tipo",
    });
    const lastResult = await screen.findByRole("button", {
      name: /Medicamento teste/,
    });

    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    lastResult.focus();
    fireEvent.keyDown(lastResult, { key: "Tab" });
    expect(searchInput).toHaveFocus();

    searchInput.focus();
    fireEvent.keyDown(searchInput, { key: "Tab", shiftKey: true });
    expect(lastResult).toHaveFocus();
  });

  it("fecha com Escape e devolve o foco ao botão Buscar", async () => {
    render(<Transactions />);

    const searchButton = screen.getByRole("button", {
      name: "Buscar medicamento",
    });
    fireEvent.click(searchButton);

    const dialog = screen.getByRole("dialog", { name: "Buscar medicamento" });
    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(searchButton).toHaveFocus();
    });
  });

  it("não envia quando o medicamento está vazio", async () => {
    const { container } = render(<Transactions />);
    await screen.findByText("Nenhuma movimentação encontrada.");
    fillEntryForm();

    fireEvent.submit(container.querySelector("form")!);

    expect(
      await screen.findByText("Selecione um medicamento válido."),
    ).toBeInTheDocument();
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Buscar medicamento" }),
    ).toHaveFocus();
  });

  it("não envia um ID pré-selecionado ausente do catálogo", async () => {
    mocks.preselectedMedId = "999";
    const { container } = render(<Transactions />);
    await screen.findByText("Nenhuma movimentação encontrada.");
    fillEntryForm();

    fireEvent.submit(container.querySelector("form")!);

    expect(
      await screen.findByText("Selecione um medicamento válido."),
    ).toBeInTheDocument();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("envia a entrada com o ID válido e atualiza o histórico", async () => {
    render(<Transactions />);
    await selectMedication();
    fillEntryForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Salvar Movimentação" }),
    );

    expect(
      await screen.findByText("Movimentação registrada com sucesso!"),
    ).toBeInTheDocument();
    expect(supabase.rpc).toHaveBeenCalledWith(
      "process_movement",
      expect.objectContaining({
        p_medicamento_id: 10,
        p_ubs_id: 1,
        p_tipo: "entrada",
        p_quantidade: 3,
        p_lote: "LOTE-TESTE",
        p_vencimento: "2030-12-31",
      }),
    );
    expect(mocks.triggerInventoryReload).toHaveBeenCalledOnce();
  });

  it("mostra erro de saldo sem limpar os dados do formulário", async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "Saldo insuficiente" },
    } as never);
    render(<Transactions />);
    await selectMedication();
    fillEntryForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Salvar Movimentação" }),
    );

    expect(
      await screen.findByText("Saldo insuficiente para o lote selecionado."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Quantidade")).toHaveValue(3);
    expect(mocks.triggerInventoryReload).not.toHaveBeenCalled();
  });

  it("mostra erro inesperado quando o RPC lança uma exceção", async () => {
    vi.mocked(supabase.rpc).mockRejectedValueOnce(new Error("Falha de rede"));
    render(<Transactions />);
    await selectMedication();
    fillEntryForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Salvar Movimentação" }),
    );

    expect(await screen.findByText("Erro inesperado.")).toBeInTheDocument();
    expect(mocks.triggerInventoryReload).not.toHaveBeenCalled();
  });
});
