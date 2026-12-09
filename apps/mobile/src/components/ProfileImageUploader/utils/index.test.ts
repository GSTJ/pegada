const mockSize: { value: { width: number; height: number } | undefined } = {
  value: undefined,
};

const mockManipulate = jest.fn(
  (uri: string, _actions: unknown[], _opts: unknown) =>
    Promise.resolve({ uri, width: 0, height: 0 }),
);

jest.mock<Record<string, unknown>>("react-native", () => ({
  Alert: { alert: jest.fn() },
  Image: {
    getSize: (
      _uri: string,
      onSuccess: (width: number, height: number) => void,
      onError: () => void,
    ) => {
      if (mockSize.value)
        onSuccess(mockSize.value.width, mockSize.value.height);
      else onError();
    },
  },
}));

jest.mock<Record<string, unknown>>("expo-asset", () => ({ Asset: {} }));

jest.mock<Record<string, unknown>>("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  documentDirectory: "file:///docs/",
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  copyAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  uploadAsync: jest.fn(),
}));

jest.mock<Record<string, unknown>>("expo-image-manipulator", () => ({
  SaveFormat: { WEBP: "webp" },
  manipulateAsync: (uri: string, actions: unknown[], opts: unknown) =>
    mockManipulate(uri, actions, opts),
}));

jest.mock<Record<string, unknown>>("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "images" },
}));

jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

jest.mock<Record<string, unknown>>("@/services/e2e", () => ({
  isMaestroE2EBuild: () => false,
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: () => undefined,
}));

jest.mock<Record<string, unknown>>("@/services/get-mime-type", () => ({
  getMimeType: () => "image/webp",
}));

import {
  compressImage,
  getResizeActions,
  MAX_UPLOAD_HEIGHT,
  MAX_UPLOAD_WIDTH,
} from ".";

beforeEach(() => {
  mockManipulate.mockClear();
  mockSize.value = undefined;
});

describe("getResizeActions", () => {
  it("brings a 12MP landscape photo down to 1080 wide", () => {
    expect(getResizeActions({ width: 4000, height: 3000 })).toStrictEqual([
      { resize: { width: MAX_UPLOAD_WIDTH } },
    ]);
  });

  it("brings a 12MP 9:16 crop down to 1080 wide, which fits the height too", () => {
    expect(getResizeActions({ width: 2268, height: 4032 })).toStrictEqual([
      { resize: { width: MAX_UPLOAD_WIDTH } },
    ]);
  });

  it("constrains the long edge of a very tall image instead", () => {
    // 1000 wide is inside the width limit; 3000 tall is not.
    expect(getResizeActions({ width: 1000, height: 3000 })).toStrictEqual([
      { resize: { height: MAX_UPLOAD_HEIGHT } },
    ]);
  });

  it.each([
    { width: 1080, height: 1920 },
    { width: 800, height: 600 },
    { width: 1, height: 1 },
  ])("leaves %p alone, because a resize would only upscale", (size) => {
    expect(getResizeActions(size)).toStrictEqual([]);
  });

  it.each([
    undefined,
    { width: 0, height: 0 },
    { width: Number.NaN, height: 10 },
  ])("does not guess when the size is unknown (%p)", (size) => {
    expect(getResizeActions(size)).toStrictEqual([]);
  });
});

describe("compressImage", () => {
  it("passes the resize action for a large image", async () => {
    mockSize.value = { width: 3024, height: 4032 };

    await compressImage("file:///big.jpg");

    expect(mockManipulate).toHaveBeenCalledWith(
      "file:///big.jpg",
      [{ resize: { width: 1080 } }],
      { format: "webp", compress: 0.8 },
    );
  });

  it("passes no resize for a small image", async () => {
    mockSize.value = { width: 720, height: 1280 };

    await compressImage("file:///small.jpg");

    expect(mockManipulate).toHaveBeenCalledWith("file:///small.jpg", [], {
      format: "webp",
      compress: 0.8,
    });
  });

  it("still compresses when the size cannot be read", async () => {
    await compressImage("file:///mystery.jpg");

    expect(mockManipulate).toHaveBeenCalledWith("file:///mystery.jpg", [], {
      format: "webp",
      compress: 0.8,
    });
  });
});
