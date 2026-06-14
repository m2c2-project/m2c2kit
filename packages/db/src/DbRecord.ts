export interface DbRecord<
  TContent = unknown,
  TContext = Record<string, unknown>,
> {
  id: string;
  schema_version: number;
  record_type: string;
  created_timestamp: number;
  /** Contextual information for the record, such as UUIDs and the type of the data. */
  context?: TContext;
  /** The main data content of the record. */
  content: TContent;
}
