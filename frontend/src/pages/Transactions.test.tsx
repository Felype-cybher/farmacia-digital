import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import Transactions from "./Transactions";

vi.mock("react-router-dom", () => ({
  useLocation: () => ({ state: null }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    profile: null,
    triggerInventoryReload: vi.fn(),
  }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));

describe("Transactions", () => {
  afterEach(() => {
    cleanup();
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
    const closeButton = screen.getByRole("button", { name: "Fechar busca" });

    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });

    fireEvent.keyDown(closeButton, { key: "Tab" });
    expect(searchInput).toHaveFocus();

    fireEvent.keyDown(searchInput, { key: "Tab", shiftKey: true });
    expect(closeButton).toHaveFocus();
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
});
