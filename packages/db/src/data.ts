import { Dexie } from "dexie";
import {
  LOCAL_DATABASE_NAME,
  LOCAL_DATABASE_VERSION,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
import { inspectDatabaseCompatibility } from "./inspectDatabaseCompatibility";
import { exportAllTables } from "./exportAllTables";
import { runExclusiveDatabaseInitialization } from "./runExclusiveDatabaseInitialization";

const db = new Dexie(LOCAL_DATABASE_NAME);

db.version(LOCAL_DATABASE_VERSION).stores(localDatabaseSchemaV2);

function appendParagraph(text: string) {
  const paragraph = document.createElement("p");
  paragraph.appendChild(document.createTextNode(text));
  document.body.appendChild(paragraph);
  return paragraph;
}

function appendLink(label: string, href: string, download?: string) {
  const paragraph = document.createElement("p");
  const link = document.createElement("a");
  link.appendChild(document.createTextNode(label));
  link.href = href;
  if (download) {
    link.setAttribute("download", download);
  }
  paragraph.appendChild(link);
  document.body.appendChild(paragraph);
}

function appendTableDeleteButton(tableName: string) {
  const button = document.createElement("button");
  button.appendChild(document.createTextNode(`delete ${tableName}`));
  button.onclick = () => {
    if (confirm(`PERMANENTLY delete all data in ${tableName}?`)) {
      db.table(tableName)
        .clear()
        .then(() => {
          console.log(`${tableName} deleted`);
        })
        .catch((err) => {
          console.error(`Could not delete ${tableName}. err: ${err}`);
        });
    }
  };
  document.body.appendChild(button);
}

// Inspection/export deliberately rejects v1 without application initialization
// policy: opening this page must never automatically discard legacy data.
async function renderDataUtility() {
  await runExclusiveDatabaseInitialization(LOCAL_DATABASE_NAME, async () => {
    await inspectDatabaseCompatibility(LOCAL_DATABASE_NAME);
    await db.open();
  });

  const exportedTables = await exportAllTables(db);

  exportedTables.forEach((tableRows) => {
    appendParagraph(`${tableRows.table} count: ${tableRows.rows.length}`);
    appendTableDeleteButton(tableRows.table);
  });

  // This JSON export does not preserve File bytes from recordFiles. Binary
  // database export is intentionally unsupported by this utility.
  // TODO: Consider adding a binary export option that preserves File bytes, e.g., by
  // creating a zip file containing the JSON export and all File bytes.
  const blob = new Blob([JSON.stringify(exportedTables)], {
    type: "application/json",
  });
  const objectUrl = URL.createObjectURL(blob);
  const downloadName = `m2c2db-${new Date().toISOString()}.json`;

  appendLink("download data", objectUrl, downloadName);
  appendLink("view data", objectUrl);
}

void renderDataUtility().catch((err) => {
  console.error(`Could not render data utility. err: ${err}`);
});
