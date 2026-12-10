import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignupForm from "./form";

const fixture = vi.hoisted(() => ({
  host: "https://accounts.example.test/v1",
  register: vi.fn(),
  reset: vi.fn(),
  postMessage: vi.fn(),
}));

vi.mock("../../redux/services/PrincipalService", () => ({
  useAddPrincipalMutation: () => [fixture.register, { reset: fixture.reset }],
}));
vi.mock("@thorapi/utils/valkyraiHost", () => ({
  getValkyraiHost: () => fixture.host,
}));
vi.mock("@thorapi/utils/vscode", () => ({
  vscode: { isAvailable: () => true, postMessage: fixture.postMessage },
}));
// Vite uses the ESM paths in the webview build. Use them here too, so the
// root-level packages don't resolve a second React through their CJS requires.
vi.mock("formik", () => import("formik/dist/formik.esm.js"));
vi.mock("react-bootstrap", () => import("react-bootstrap/esm/index.js"));
vi.mock("@valkyr/component-library/CoolButton", () => ({
  default: ({
    variant: _variant,
    ...props
  }: ComponentProps<"button"> & { variant?: string }) => <button {...props} />,
}));

const credentials = {
  username: "signup-fixture",
  password: "Fixture-Password2!",
};

const deferredRegistration = () => {
  let complete!: (response: unknown) => void;
  const promise = new Promise((resolve) => {
    complete = resolve;
  });
  fixture.register.mockReturnValue({ unwrap: () => promise });
  return complete;
};

const submit = (onSignIn?: (values: typeof credentials) => Promise<void>) => {
  const view = render(
    <MemoryRouter>
      <SignupForm onSignIn={onSignIn} />
    </MemoryRouter>,
  );
  for (const [label, value] of [
    [/first name/i, "Sample"],
    [/last name/i, "Account"],
    [/user name/i, credentials.username],
    [/email/i, "sample@example.test"],
    [/password/i, credentials.password],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Register Account" }));
  return view;
};

describe("ValorIDE account signup", () => {
  beforeEach(() => {
    fixture.host = "https://accounts.example.test/v1";
    fixture.register.mockReset();
    fixture.reset.mockClear();
    fixture.postMessage.mockClear();
  });

  it("signs in with the submitted credentials only after registration succeeds", async () => {
    const complete = deferredRegistration();
    submit();

    await waitFor(() => expect(fixture.register).toHaveBeenCalledOnce());
    expect(screen.getByRole("status")).toHaveTextContent(
      "Creating your account",
    );
    expect(screen.getByRole("button", { name: /Registering/ })).toBeDisabled();
    expect(fixture.postMessage).not.toHaveBeenCalled();

    await act(async () =>
      complete({ token: "registration-response-is-not-the-login" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Signing you in");
    expect(fixture.reset).toHaveBeenCalledOnce();
    expect(fixture.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: "accountLoginRequest",
      requestId: expect.any(String),
      credentialOrigin: "https://accounts.example.test",
      ...credentials,
    });
    const [{ requestId }] = fixture.postMessage.mock.calls[0];
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "accountLoginResult",
            requestId,
            success: true,
            credentialOrigin: "https://accounts.example.test",
            token: "fixture-login-token",
          },
        }),
      );
    });
    expect(
      await screen.findByText("Your account was created and you’re signed in."),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Sign in" }),
    ).not.toBeInTheDocument();
  });

  it("uses the Account sign-in path and keeps a recovery state if the backend rejects login", async () => {
    fixture.register.mockReturnValue({ unwrap: async () => ({}) });
    const onSignIn = vi.fn().mockRejectedValue(new Error("Login unavailable"));
    submit(onSignIn);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your account was created, but automatic sign-in didn’t complete.",
    );
    expect(onSignIn).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(fixture.register).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: "Register Account" }),
    ).not.toBeInTheDocument();
  });

  it("does not send credentials after the signup destination changes", async () => {
    const complete = deferredRegistration();
    const onSignIn = vi.fn();
    submit(onSignIn);

    await waitFor(() => expect(fixture.register).toHaveBeenCalledOnce());
    fixture.host = "https://other.example.test/v1";
    await act(async () => complete({}));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sign in at the backend where you registered",
    );
    expect(fixture.postMessage).not.toHaveBeenCalled();
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it("does not attempt login when registration fails", async () => {
    fixture.register.mockReturnValue({
      unwrap: async () => {
        throw { status: 409 };
      },
    });
    const onSignIn = vi.fn();
    submit(onSignIn);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "already in use",
    );
    expect(
      screen.getByRole("button", { name: "Register Account" }),
    ).toBeEnabled();
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it("does not start a new login after the signup form is closed", async () => {
    const complete = deferredRegistration();
    const onSignIn = vi.fn();
    const view = submit(onSignIn);
    await waitFor(() => expect(fixture.register).toHaveBeenCalledOnce());
    view.unmount();
    await act(async () => complete({}));
    expect(onSignIn).not.toHaveBeenCalled();
    expect(fixture.postMessage).not.toHaveBeenCalled();
  });
});
