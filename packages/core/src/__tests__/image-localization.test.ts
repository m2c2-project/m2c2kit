import type { Image } from "canvaskit-wasm";
import { Game, Scene, Sprite } from "..";
import { BrowserImageDataReadyEvent } from "../M2Event";
import { M2ImageStatus } from "../M2Image";
import { useLayoutTestLifecycle } from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const baseUrl = "https://example.test/card.png";
const spanishUrl = "https://example.test/card.es.png";
const fallbackUrl = "https://example.test/card.fr.png";
const baseDataUrl = "data:image/png;base64,AQ==";
const spanishDataUrl = "data:image/png;base64,Ag==";
const imageName = "card";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function response(pixel: number) {
  const buffer = new Uint8Array([pixel]).buffer;
  return { ok: true, arrayBuffer: () => Promise.resolve(buffer) } as Response;
}

function canvasBlob(source: string) {
  const bytes = Uint8Array.from(atob(source.split(",")[1]), (character) =>
    character.charCodeAt(0),
  );
  return { arrayBuffer: () => Promise.resolve(bytes.buffer) } as Blob;
}

function mockImageDecode(game: Game) {
  game.canvasKit.MakeImageFromEncoded = (encoded) => {
    let deleted = false;
    return {
      pixels: [...new Uint8Array(encoded)],
      isDeleted: () => deleted,
      delete: () => {
        deleted = true;
      },
    } as unknown as Image;
  };
}

let fetchDescriptor: PropertyDescriptor | undefined;
const fetchImage = jest.fn<Promise<Response>, [string]>();
const pixelsByUrl = new Map([
  [baseUrl, 1],
  [baseDataUrl, 1],
  [spanishUrl, 2],
  [spanishDataUrl, 2],
  [fallbackUrl, 3],
]);

beforeEach(() => {
  fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: fetchImage,
  });
  fetchImage.mockReset().mockImplementation((url) => {
    const pixel = pixelsByUrl.get(url);
    if (pixel === undefined) {
      return Promise.reject(new Error(`Unexpected image URL "${url}"`));
    }
    return Promise.resolve(response(pixel));
  });
});

afterEach(() => {
  if (fetchDescriptor) {
    Object.defineProperty(globalThis, "fetch", fetchDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "fetch");
  }
});

async function setup(fallbackLocale = "en") {
  const game = fixtures.game({
    recordEvents: true,
    locale: "en",
    fallbackLocale,
    translation: { configuration: { baseLocale: "en" } },
    images: [
      { imageName, url: baseUrl, localize: true, width: 60, height: 30 },
    ],
  });
  await game.initialize();
  mockImageDecode(game);
  const { i18n } = game;
  if (!i18n) {
    throw new Error("Expected an initialized I18n instance");
  }

  // The real loader uses FileReader to set the browser source. Deliver the
  // browser load and carry that source's bytes through the canvas export.
  jest
    .spyOn(HTMLImageElement.prototype, "src", "set")
    .mockImplementation(function (this: HTMLImageElement, source) {
      this.setAttribute("src", source);
      queueMicrotask(() => this.dispatchEvent(new Event("load")));
    });
  const drawImage = jest.fn<void, [HTMLImageElement]>();
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: jest.fn(),
    drawImage,
    scale: jest.fn(),
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const exportCanvas = jest
    .spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation((done) => {
      const drawn = drawImage.mock.lastCall?.[0];
      if (!drawn) {
        throw new Error("Expected an image on the scratch canvas");
      }
      done(canvasBlob(drawn.src));
    });

  const scene = new Scene({ name: "localized-images" });
  game.addScene(scene);
  scene.addChild(new Sprite({ imageName }));
  const prepareImage = jest.spyOn(game.imageManager, "prepareDeferredImage");
  return {
    game,
    i18n,
    scene,
    exportCanvas,
    image: game.imageManager.getImage(imageName),
    startLoad: () => {
      const count = prepareImage.mock.calls.length;
      scene.update();
      expect(prepareImage).toHaveBeenCalledTimes(count + 1);
      return prepareImage.mock.results[count].value;
    },
  };
}

function recordedImageData(game: Game) {
  return game.eventStore
    .getEvents()
    .filter((event) => event.type === "BrowserImageDataReady")
    .map((event) => (event as BrowserImageDataReadyEvent).dataUrl);
}

function expectDrawnPixel(game: Game, scene: Scene, pixel: number) {
  const canvas = game.canvasKit
    .MakeCanvasSurface("m2c2kit-canvas")
    ?.getCanvas();
  if (!canvas) {
    throw new Error("Expected a test canvas");
  }
  const draw = jest.spyOn(canvas, "drawImage");
  draw.mockClear();
  scene.update();
  scene.draw(canvas);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw.mock.lastCall?.[0]).toMatchObject({ pixels: [pixel] });
}

test("a completed image switches to the new locale in drawing, recording and replay", async () => {
  const { game, i18n, scene, startLoad } = await setup();
  await startLoad();
  expectDrawnPixel(game, scene, 1);

  i18n.locale = "es";
  await startLoad();
  expect(fetchImage.mock.calls).toEqual([[baseUrl], [spanishUrl]]);
  expectDrawnPixel(game, scene, 2);
  expect(recordedImageData(game)).toEqual([baseDataUrl, spanishDataUrl]);

  const replay = fixtures.game();
  await replay.initialize();
  mockImageDecode(replay);
  const load = jest.spyOn(replay.imageManager, "loadImages");
  const oldRequest = deferred<Response>();
  fetchImage.mockImplementationOnce(() => oldRequest.promise);
  replay.eventStore.replay([...game.eventStore.getEvents()]);
  replay.eventMaterializer.materialize(
    replay.eventStore.dequeueEvents(Infinity),
  );
  expect(load).toHaveBeenCalledTimes(2);
  await load.mock.results[1].value;
  oldRequest.resolve(response(1));
  await load.mock.results[0].value;

  expect(replay.i18n?.locale).toBe("es");
  expectDrawnPixel(replay, replay.scenes[0], 2);
});

test("a superseded fetch cannot overwrite or record bytes when its URL is selected again", async () => {
  const { game, i18n, scene, image, startLoad } = await setup();
  const oldRequest = deferred<Response>();
  fetchImage.mockImplementationOnce(() => oldRequest.promise);
  const oldLoad = startLoad();

  i18n.locale = "es";
  i18n.locale = "en";
  await startLoad();
  oldRequest.resolve(response(3));
  await oldLoad;

  expect(image).toMatchObject({
    url: baseUrl,
    status: M2ImageStatus.Ready,
    dataUrl: baseDataUrl,
  });
  expectDrawnPixel(game, scene, 1);
  expect(recordedImageData(game)).toEqual([baseDataUrl]);
});

test("a superseded browser decode cannot replace the current CanvasKit image", async () => {
  const { game, i18n, scene, image, startLoad, exportCanvas } = await setup();
  const oldExport = deferred<BlobCallback>();
  exportCanvas.mockImplementationOnce((done) => oldExport.resolve(done));
  const oldLoad = startLoad();
  const finishOldExport = await oldExport.promise;

  i18n.locale = "es";
  await startLoad();
  const current = image.canvaskitImage;
  finishOldExport(canvasBlob(baseDataUrl));
  await oldLoad;

  expect(current?.isDeleted()).toBe(false);
  expect(image.canvaskitImage).toBe(current);
  expectDrawnPixel(game, scene, 2);
  expect(recordedImageData(game)).toEqual([baseDataUrl, spanishDataUrl]);
});

test.each(["primary", "fallback"])(
  "a superseded %s failure leaves the newly configured load deferred",
  async (stage) => {
    const { game, i18n, image, startLoad } = await setup("fr");
    const oldRequest = deferred<Response>();
    const requestStarted = deferred<void>();
    if (stage === "fallback") {
      fetchImage.mockRejectedValueOnce(new Error("missing primary"));
    }
    fetchImage.mockImplementationOnce(() => {
      requestStarted.resolve();
      return oldRequest.promise;
    });
    const oldLoad = startLoad();
    await requestStarted.promise;

    i18n.locale = "es";
    const requestCount = fetchImage.mock.calls.length;
    oldRequest.reject(new Error("superseded request failed"));
    await oldLoad;
    expect(fetchImage).toHaveBeenCalledTimes(requestCount);
    expect(image).toMatchObject({
      url: spanishUrl,
      status: M2ImageStatus.Deferred,
      fallbackLocalizationUrls: [fallbackUrl, baseUrl],
    });

    await startLoad();
    expect(recordedImageData(game)).toEqual([spanishDataUrl]);
    expect(image.isFallback).toBe(false);
  },
);

test("a configured fallback can reuse bytes cached for its own URL", async () => {
  const { game, i18n, image, startLoad } = await setup();
  await startLoad();
  i18n.locale = "es";
  fetchImage.mockRejectedValueOnce(new Error("missing Spanish file"));
  await startLoad();

  expect(fetchImage.mock.calls).toEqual([[baseUrl], [spanishUrl]]);
  expect(image).toMatchObject({
    url: baseUrl,
    status: M2ImageStatus.Ready,
    isFallback: true,
    dataUrl: baseDataUrl,
  });
  expect(recordedImageData(game)).toEqual([baseDataUrl, baseDataUrl]);
});
