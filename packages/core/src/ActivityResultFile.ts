/**
 * A browser file associated with an activity result document.
 *
 * `documentUuid` matches the `document_uuid` value of the associated trial.
 * The referenced `File` carries its own `name`, `type`, `size`, and
 * `lastModified` metadata. This object retains a reference to that `File`; it
 * does not base64-encode or copy the file bytes.
 */
export interface ActivityResultFile {
  /** Stable UUID identifying this attachment, generated after validation. */
  readonly fileUuid: string;
  /** UUID of the activity result document to which this file belongs. */
  readonly documentUuid: string;
  /** Immutable browser File associated with the result document. */
  readonly file: File;
}
