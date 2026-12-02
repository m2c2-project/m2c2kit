import { CanvasKit, Paint } from "canvaskit-wasm";
import { M2Image, M2ImageStatus } from "./M2Image";
import { BrowserImage } from "./BrowserImage";
import { Game } from "./Game";
import { Sprite } from "./Sprite";
import { M2c2KitHelpers } from "./M2c2KitHelpers";
import { GameBaseUrls } from "./GameBaseUrls";
import { M2NodeType } from "./M2NodeType";
import { CanvasKitHelpers } from "./CanvasKitHelpers";
import { BrowserImageDataReadyEvent, M2EventType } from "./M2Event";
import { M2Error } from "./M2Error";

/**
 * Fetches, loads, and provides images to the game.
 */
export class ImageManager {
  images: Record<string, M2Image> = {};
  private canvasKit: CanvasKit;
  private _scratchCanvas?: HTMLCanvasElement;
  private ctx?: CanvasRenderingContext2D;
  private scale?: number;
  private game: Game;
  private baseUrls: GameBaseUrls;
  private readonly loadGenerations = new WeakMap<M2Image, number>();
  private readonly cachedDataUrlSources = new WeakMap<M2Image, string>();
  missingLocalizationImagePaint?: Paint;

  constructor(game: Game, baseUrls: GameBaseUrls) {
    this.game = game;
    this.baseUrls = baseUrls;
    this.canvasKit = game.canvasKit;
  }

  /**
   * Loads image assets and makes them ready to use during the game initialization.
   *
   * @internal For m2c2kit library use only
   *
   * @remarks Typically, a user won't call this because the m2c2kit
   * framework will call this automatically.
   *
   * @param browserImages - array of BrowserImage objects
   * @returns A promise that completes when all images have loaded
   */
  initializeImages(
    browserImages: Array<BrowserImage> | undefined,
  ): Promise<void> {
    return this.loadImages(browserImages ?? []);
    //this.removeScratchCanvas();
  }

  /**
   * Loads an array of images and makes them ready for the game.
   *
   * @remarks Using the browser's image rendering, this method converts the
   * images (png, jpg, svg, or svg string) into m2c2kit images ({@link M2Image}).
   * Rendering is an async activity, and thus this method returns a promise.
   * Rendering of all images is done in parallel.
   *
   * @param browserImages - an array of {@link BrowserImage}
   * @returns A promise that completes when all images have loaded
   */
  async loadImages(browserImages: Array<BrowserImage>) {
    if (browserImages.length === 0) {
      return;
    }
    this.checkImageNamesForDuplicates(browserImages);

    const renderImagesPromises = browserImages.map((browserImage) => {
      /**
       * url is undefined if the image is an svg string. If the url has
       * a scheme, then we do not alter the url. Otherwise, we prepend the
       * game assets base URL and look for the full URL in the manifest.
       */
      let url = browserImage.url;
      if (browserImage.url && !M2c2KitHelpers.urlHasScheme(browserImage.url)) {
        url = M2c2KitHelpers.getUrlFromManifest(
          this.game,
          `${this.baseUrls.assets}/${browserImage.url}`,
        );
      }
      if (browserImage.dataUrl) {
        url = browserImage.dataUrl;
      }
      const m2Image: M2Image = {
        imageName: browserImage.imageName,
        url: url,
        originalUrl: url,
        isFallback: false,
        localize: browserImage.localize ?? false,
        svgString: browserImage.svgString,
        canvaskitImage: undefined,
        width: browserImage.width,
        height: browserImage.height,
        status: browserImage.lazy
          ? M2ImageStatus.Deferred
          : M2ImageStatus.Loading,
      };

      if (m2Image.localize) {
        this.configureImageLocalization(m2Image);
      }

      this.images[browserImage.imageName] = m2Image;
      if (m2Image.status === M2ImageStatus.Loading) {
        return this.renderM2Image(m2Image, this.advanceLoadGeneration(m2Image));
      }
      return Promise.resolve();
    });
    await Promise.all(renderImagesPromises);
  }

  private configureImageLocalization(m2Image: M2Image) {
    m2Image.fallbackLocalizationUrls = new Array<string>();
    if (m2Image.originalUrl && this.game.i18n?.locale) {
      this.advanceLoadGeneration(m2Image);
      // localized images are always treated as deferred images
      m2Image.status = M2ImageStatus.Deferred;
      if (this.game.i18n?.fallbackLocale) {
        if (this.game.i18n?.fallbackLocale !== this.game.i18n?.baseLocale) {
          m2Image.fallbackLocalizationUrls.push(
            this.localizeImageUrl(
              m2Image.originalUrl,
              this.game.i18n.fallbackLocale,
            ),
          );
        }
      }

      if (this.game.i18n?.locale === this.game.i18n?.baseLocale) {
        m2Image.url = m2Image.originalUrl;
      } else {
        m2Image.url = this.localizeImageUrl(
          m2Image.originalUrl,
          this.game.i18n.locale,
        );
      }

      if (m2Image.url !== m2Image.originalUrl) {
        m2Image.fallbackLocalizationUrls.push(m2Image.originalUrl);
      }

      if (
        this.game.i18n.missingLocalizationColor &&
        !this.missingLocalizationImagePaint
      ) {
        this.missingLocalizationImagePaint = CanvasKitHelpers.makePaint(
          this.canvasKit,
          this.game.i18n.missingLocalizationColor,
          this.canvasKit.PaintStyle.Fill,
          true,
        );
      }
    }
  }

  /**
   * Localizes the image URL by appending the locale to the image URL,
   * immediately before the file extension.
   *
   * @remarks For example, `https://url.com/file.png` in en-US locale
   * becomes `https://url.com/file.en-US.png`. A URL without an extension
   * will throw an error.
   *
   * @param url - url of the image
   * @param locale - locale in format of xx-YY, where xx is the language code
   * and YY is the country code
   * @returns localized url
   */
  private localizeImageUrl(url: string, locale: string) {
    const extensionIndex = url.lastIndexOf(".");
    if (extensionIndex === -1) {
      throw new M2Error("URL does not have an extension");
    }
    const localizedUrl =
      url.slice(0, extensionIndex) + `.${locale}` + url.slice(extensionIndex);
    return localizedUrl;
  }

  /**
   * Sets an image to be re-rendered within the current locale.
   */
  reinitializeLocalizedImages() {
    Object.keys(this.game.imageManager.images).forEach((imageName) => {
      const m2Image = this.game.imageManager.images[imageName];
      if (m2Image.localize) {
        this.game.imageManager.configureImageLocalization(m2Image);
      }
    });
    const sprites = this.game.nodes.filter(
      (node) => node.type === M2NodeType.Sprite,
    ) as Array<Sprite>;
    sprites.forEach((sprite) => {
      sprite.needsInitialization = true;
    });
  }

  /**
   * Re-renders all images using the current device pixel ratio.
   *
   * @remarks This is necessary when moving the game between monitors with
   * different DPI settings, as the physical pixel representation of the
   * images needs to be updated for sharpness and correct scaling.
   */
  async reinitializeAllImages(): Promise<void> {
    this.scale = window.devicePixelRatio;
    const imagesToReRender = Object.values(this.images).filter(
      (image) =>
        image.status === M2ImageStatus.Ready &&
        (image.url !== undefined || image.svgString !== undefined),
    );
    for (const image of imagesToReRender) {
      // An earlier render can await through a locale change or replacement.
      if (
        this.images[image.imageName] === image &&
        image.status === M2ImageStatus.Ready
      ) {
        await this.renderM2Image(image, this.advanceLoadGeneration(image));
      }
    }
  }

  private advanceLoadGeneration(image: M2Image): number {
    const generation = (this.loadGenerations.get(image) ?? 0) + 1;
    this.loadGenerations.set(image, generation);
    return generation;
  }

  private isCurrentLoad(image: M2Image, generation: number): boolean {
    return (
      this.images[image.imageName] === image &&
      this.loadGenerations.get(image) === generation
    );
  }

  private checkImageNamesForDuplicates(browserImages: BrowserImage[]) {
    const findDuplicates = (arr: string[]) =>
      arr.filter((item, index) => arr.indexOf(item) != index);
    const duplicateImageNames = findDuplicates(
      browserImages.map((i) => i.imageName),
    );
    if (duplicateImageNames.length > 0) {
      throw new M2Error(
        `image names must be unique. these image names are duplicated within a game ${this.game.id}: ` +
          duplicateImageNames.join(", "),
      );
    }
  }

  /**
   * Makes ready to the game a m2c2kit image ({@link M2Image}) that was
   * previously loaded, but whose browser rendering was deferred.
   *
   * @internal For m2c2kit library use only
   *
   * @param image - M2Image to render and make ready
   * @returns A promise that completes when the image is ready
   */
  prepareDeferredImage(image: M2Image): Promise<void> {
    if (this.images[image.imageName] !== image) {
      return Promise.resolve();
    }
    const generation = this.advanceLoadGeneration(image);
    image.status = M2ImageStatus.Loading;
    image.isFallback = false;
    return this.renderM2Image(image, generation).catch(
      async (originalError: unknown) => {
        if (!this.isCurrentLoad(image, generation)) {
          return;
        }
        image.isFallback = true;
        let lastError = originalError;
        // All fallback attempts belong to this load's generation.
        while (image.fallbackLocalizationUrls?.length) {
          image.url = image.fallbackLocalizationUrls.shift();
          try {
            await this.renderM2Image(image, generation);
            return;
          } catch (error) {
            if (!this.isCurrentLoad(image, generation)) {
              return;
            }
            lastError = error;
          }
        }
        image.status = M2ImageStatus.Error;
        const source = image.svgString ? "svgString" : `url: ${image.url}`;
        throw new M2Error(
          `prepareDeferredImage(): unable to render image named ${image.imageName}. image source was ${source}`,
          { cause: lastError },
        );
      },
    );
  }

  /**
   * Uses the browser to render an image to a CanvasKit Image and make it
   * ready to the game as an M2Image.
   *
   * @remarks This is complex because we rely on the browser's rendering
   * and HTML image element processing. This involves a number of steps,
   * including events, callbacks, and error handling. In addition, there
   * are two types of images to be rendered: 1) url to an image (e.g., jpg,
   * png, svg), and 2) svg string.
   *
   * @param image - The M2Image to render
   * @param generation - The current load generation for this attempt
   * @returns A promise of type void that resolves when the image has been
   * rendered
   */
  private renderM2Image(image: M2Image, generation: number): Promise<void> {
    const { url, svgString } = image;
    const isCurrent = () => this.isCurrentLoad(image, generation);
    const imgElement = document.createElement("img");
    const renderAfterBrowserLoad = async () => {
      if (!isCurrent()) {
        return;
      }
      if (!this.scratchCanvas || !this.ctx || !this.scale) {
        throw new M2Error("image manager not set up");
      }

      this.scratchCanvas.width = image.width * this.scale;
      this.scratchCanvas.height = image.height * this.scale;
      this.ctx.scale(this.scale, this.scale);
      this.ctx.clearRect(0, 0, image.width, image.height);
      this.ctx.drawImage(imgElement, 0, 0, image.width, image.height);

      // // commented code does the same as below this.scratchCanvas.toBlob(),
      // // but uses canvaskit methods, which are faster.
      // // TODO: explore which approach is better.
      // const canvaskitImage = this.canvasKit.MakeImageFromCanvasImageSource(this.scratchCanvas);
      // console.log(
      //   `image loaded. name: ${image.imageName}, w: ${image.width}, h: ${image.height}`,
      // );
      // this.images[image.imageName].canvaskitImage = canvaskitImage;
      // this.images[image.imageName].status = M2ImageStatus.Ready;
      // const sprites = this.game.nodes.filter(
      //   (e) => e.type === "Sprite",
      // ) as Sprite[];
      // sprites.forEach((sprite) => {
      //   if (sprite.imageName === image.imageName) {
      //     sprite.needsInitialization = true;
      //   }
      // });
      const blob = await new Promise<Blob | null>((resolve) => {
        this.scratchCanvas.toBlob(resolve);
      });
      if (!blob) {
        throw new M2Error(
          `renderM2Image(): toBlob() returned null for image "${image.imageName}"`,
        );
      }

      const buffer = await blob.arrayBuffer();
      if (!isCurrent()) {
        return;
      }
      const canvaskitImage = this.canvasKit.MakeImageFromEncoded(buffer);
      if (!canvaskitImage) {
        throw new M2Error(
          `could not create image with name "${image.imageName}."`,
        );
      }
      console.log(
        `image loaded. name: ${image.imageName}, w: ${image.width}, h: ${image.height}`,
      );
      if (image.canvaskitImage && !image.canvaskitImage.isDeleted()) {
        image.canvaskitImage.delete();
      }
      image.canvaskitImage = canvaskitImage;
      image.status = M2ImageStatus.Ready;
      const sprites = this.game.nodes.filter(
        (e) => e.type === "Sprite",
      ) as Sprite[];
      sprites.forEach((sprite) => {
        if (sprite.imageName === image.imageName) {
          sprite.needsInitialization = true;
        }
      });
    };

    return new Promise<void>((resolve, reject) => {
      const publishSource = (
        source: string,
        data: Pick<BrowserImageDataReadyEvent, "dataUrl" | "svgString">,
      ) => {
        imgElement.src = source;
        const event: BrowserImageDataReadyEvent = {
          type: M2EventType.BrowserImageDataReady,
          target: this,
          imageName: image.imageName,
          width: image.width,
          height: image.height,
          ...data,
          ...M2c2KitHelpers.createFrameUpdateTimestamps(),
        };
        this.game.eventStore.addEvent(event);
      };

      imgElement.width = image.width;
      imgElement.height = image.height;
      imgElement.crossOrigin = "Anonymous";
      imgElement.onerror = () => {
        reject(
          new Error(
            `unable to render image named ${image.imageName}. image source was ${svgString ? "svgString" : `url: ${url}`}`,
          ),
        );
      };
      imgElement.onload = () => {
        /**
         * TODO: Add some warnings (or throw error?) if the SVG does not have
         * height/width or a viewBox. see prior versions of this code for some
         * of the logic. A SVG, either a svgString or a url pointing to an SVG,
         * without height/width or a viewBox will not display properly -- it
         * will not be resized to the correct size.
         */
        void renderAfterBrowserLoad().then(resolve, reject);
      };

      if (!svgString && !url) {
        throw new M2Error(
          `no svgString or url provided for image named ${image.imageName}`,
        );
      }
      if (svgString && url) {
        throw new M2Error(
          `provide svgString or url. both were provided for image named ${image.imageName}`,
        );
      }
      if (svgString) {
        publishSource("data:image/svg+xml," + encodeURIComponent(svgString), {
          svgString,
        });
      } else if (url) {
        /**
         * Check if we have a cached data URL from a previous load.
         * This avoids re-fetching and re-converting during reinitialize operations.
         */
        if (image.dataUrl && this.cachedDataUrlSources.get(image) === url) {
          publishSource(image.dataUrl, { dataUrl: image.dataUrl });
        } else {
          /**
           * Originally, below was a single line: imgElement.src = m2Image.url
           * This worked, but this prevented us from intercepting this image
           * request and modifying the url (we do this by patching the
           * fetch function in some use cases, such as in the playground).
           * So, now we fetch the image ourselves and set the image src
           * to a constructed data url.
           */
          void fetch(url)
            .then((response) => {
              if (!response.ok) {
                throw new M2Error(
                  `renderM2Image(): unable to fetch image "${image.imageName}" from "${url}" (HTTP ${response.status})`,
                );
              }
              return response.arrayBuffer();
            })
            .then((data) => this.arrayBufferToBase64Async(data))
            .then((base64String) => {
              if (!isCurrent()) {
                resolve();
                return;
              }
              const subtype = this.inferImageSubtypeFromUrl(url);
              const dataUrl =
                "data:image/" + subtype + ";base64," + base64String;
              image.dataUrl = dataUrl;
              this.cachedDataUrlSources.set(image, url);
              publishSource(dataUrl, { dataUrl });
            })
            .catch(reject);
        }
      }
    }).catch((error: unknown) => {
      if (isCurrent()) {
        throw error;
      }
    });
  }

  private arrayBufferToBase64Async(buffer: ArrayBuffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const fileReader = new FileReader();

      fileReader.onload = () => {
        const result = fileReader.result;
        const base64 =
          typeof result === "string" ? result.split(",", 2)[1] : undefined;

        if (base64 === undefined) {
          reject(new M2Error("Could not convert image bytes to Base64"));
          return;
        }

        resolve(base64);
      };

      fileReader.onerror = () => {
        reject(
          new M2Error("Could not read image bytes", {
            cause: fileReader.error,
          }),
        );
      };

      fileReader.readAsDataURL(new Blob([buffer]));
    });
  }

  private inferImageSubtypeFromUrl(url?: string) {
    // handle case of it being Data URL
    if (url?.startsWith("data:image/")) {
      const parts = url.split(";");
      const subtype = parts[0].split("/")[1];
      return subtype;
    }

    // default to jpeg if no extension
    let subtype = "jpeg";
    if (url?.includes(".")) {
      subtype = url.split(".").pop()?.toLowerCase() ?? "jpeg";
      if (subtype === "") {
        subtype = "jpeg";
      }
    }
    if (subtype === "svg") {
      subtype = "svg+xml";
    }
    return subtype;
  }

  /**
   * Returns a m2c2kit image ({@link M2Image}) that has been loaded by the ImageManager.
   *
   * @internal For m2c2kit library use only
   *
   * @remarks Typically, a user won't call this because they use a higher-level
   * abstraction (m2c2kit Sprite).
   *
   * @param imageName - The name given to the previously rendered image
   * @returns A m2c2kit image
   */
  getImage(imageName: string): M2Image {
    return this.images[imageName];
  }

  /**
   * Adds a m2c2kit image ({@link M2Image}) to the images ready for the game.
   *
   * @internal For m2c2kit library use only
   *
   * @remarks Typically, a programmer won't call this because images will be
   * automatically rendered and loaded in initializeImages().
   * One reason this function is called in-game is when the game takes
   * a screenshot and adds it as an outgoing image for transitions.
   *
   * @param image - A m2c2kit image
   */
  addImage(image: M2Image): void {
    this.images[image.imageName] = image;
  }

  /**
   * Frees up resources allocated by the ImageManager.
   *
   * @internal For m2c2kit library use only
   *
   * @remarks This will be done automatically by the m2c2kit library; the
   * end-user must not call this.
   */
  dispose(): void {
    Object.values(this.images)
      .filter((image) => !image.canvaskitImage?.isDeleted())
      .forEach((image) => {
        image.canvaskitImage?.delete();
      });
    this.images = {};
    this.removeScratchCanvas();
    if (this.missingLocalizationImagePaint) {
      this.missingLocalizationImagePaint.delete();
    }
  }

  /**
   * Returns the scratchCanvas, which is an extra, non-visible canvas in the
   * DOM we use so the native browser can render images like svg, png, jpg,
   * that we later will convert to CanvasKit Image.
   */
  private get scratchCanvas(): HTMLCanvasElement {
    if (!this._scratchCanvas) {
      this._scratchCanvas = document.createElement("canvas");
      // use a random number in the id to avoid collisions
      this._scratchCanvas.id = `m2c2kit-scratch-canvas-${
        this.game.id
      }-${Math.floor(Math.random() * 1000000)}`;
      this._scratchCanvas.hidden = true;
      document.body.appendChild(this._scratchCanvas);

      const context2d = this._scratchCanvas.getContext("2d");
      if (context2d === null) {
        throw new M2Error(
          "could not get 2d canvas context from scratch canvas",
        );
      }
      this.ctx = context2d;
      this.scale = window.devicePixelRatio;
    }
    return this._scratchCanvas;
  }

  private removeScratchCanvas(): void {
    this.ctx = undefined;
    this._scratchCanvas?.remove();
  }
}
