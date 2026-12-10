import { Language } from "@pegada/shared/i18n/types/types";

import { createLanguageSync, languageForServer } from "./sync-language";

describe("languageForServer", () => {
  it.each([
    ["pt-BR", Language.PtBr],
    ["pt", Language.PtBr],
    ["en-US", Language.EnUs],
    ["en-GB", Language.EnUs],
  ])("maps %s to %s", (tag, expected) => {
    expect(languageForServer(tag)).toBe(expected);
  });

  it("sends the default for a locale the app has no copy for", () => {
    expect(languageForServer("es-MX")).toBe(Language.Default);
    expect(languageForServer(undefined)).toBe(Language.Default);
  });
});

describe("createLanguageSync", () => {
  const flush = () =>
    new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

  it("sends the language once per distinct value", () => {
    const send = jest.fn(async () => undefined);
    const sync = createLanguageSync({ send, onError: jest.fn() });

    sync("pt-BR");
    sync("pt-BR");
    sync("pt");
    sync("en-US");
    sync("en-US");

    expect(send.mock.calls).toStrictEqual([[Language.PtBr], [Language.EnUs]]);
  });

  it("retries the same value after a failed send and reports the error", async () => {
    const error = new Error("offline");
    const send = jest
      .fn<Promise<unknown>, [Language]>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const onError = jest.fn();
    const sync = createLanguageSync({ send, onError });

    sync("pt-BR");
    await flush();
    expect(onError).toHaveBeenCalledWith(error);

    sync("pt-BR");
    await flush();
    expect(send).toHaveBeenCalledTimes(2);

    sync("pt-BR");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("survives a send that throws synchronously", async () => {
    const send = jest.fn(() => {
      throw new Error("no client yet");
    });
    const onError = jest.fn();
    const sync = createLanguageSync({ send, onError });

    expect(() => sync("pt-BR")).not.toThrow();
    await flush();
    expect(onError).toHaveBeenCalled();
  });
});
