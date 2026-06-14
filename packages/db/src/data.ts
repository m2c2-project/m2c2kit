import { Dexie } from "dexie";
import {
  LOCAL_DATABASE_NAME,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
import { migrateLegacyDatabase } from "./migrateV1ToV2";
import { exportAllTables } from "./exportAllTables";

const db = new Dexie(LOCAL_DATABASE_NAME);

db.version(1).stores(localDatabaseSchemaV2);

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

async function renderDataUtility() {
  const migratedKeyValueRecords = await migrateLegacyDatabase(LOCAL_DATABASE_NAME);
  await db.open();
  if (migratedKeyValueRecords.length > 0) {
    await db.table("keyValueStore").bulkPut(migratedKeyValueRecords);
  }

  const exportedTables = await exportAllTables(db);

  exportedTables.forEach((tableRows) => {
    appendParagraph(`${tableRows.table} count: ${tableRows.rows.length}`);
    appendTableDeleteButton(tableRows.table);
  });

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
