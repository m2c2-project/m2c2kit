import { WebSocketServer, WebSocket, AddressInfo } from "ws";

enum Role {
  APP = "app",
  DRIVER = "driver",
}

interface AutomationClient {
  ws: WebSocket;
  uuid: string;
  role: Role;
}

class Timestamp {
  static now(): string {
    return new Date().toISOString();
  }
}

let clients = new Array<AutomationClient>();
const wss = new WebSocketServer({ port: 8080 });

wss.on("listening", () => {
  const address = wss.address();
  // eslint-disable-next-line no-prototype-builtins
  if (address.hasOwnProperty("port")) {
    console.log(
      `${Timestamp.now()}: m2c2kit automation controller listening on port ${
        (address as AddressInfo).port
      } `,
    );
  } else {
    console.log(`${Timestamp.now()}: m2c2kit automation controller listening.`);
  }
});

wss.on("connection", function connection(ws, req) {
  let role: Role;
  if (req.url?.includes("role=app")) {
    role = Role.APP;
  } else if (req.url?.includes("role=driver")) {
    role = Role.DRIVER;
  } else {
    console.error("unknown client role. client rejected.");
    return;
  }

  const client = { uuid: Uuid.generate(), role: role, ws: ws };
  /**
   * Currently, we can have only one app and one driver connected,
   * so remove any existing one before adding another client of the same type
   */
  clients = clients.filter((c) => c.role != client.role);
  clients.push(client);

  console.log(
    `${Timestamp.now()}: client ${client.role}:${client.uuid} connected`,
  );
  console.log(
    `${Timestamp.now()}: total connected clients = ${clients.length}`,
  );

  ws.on("message", (data) => {
    const msg = data.toString();

    let recipient: AutomationClient | undefined;

    if (client.role === Role.DRIVER) {
      recipient = clients.filter((c) => c.role === Role.APP).find(Boolean);
    } else if (client.role === Role.APP) {
      recipient = clients.filter((c) => c.role === Role.DRIVER).find(Boolean);
    }

    if (!recipient) {
      console.log(
        `${Timestamp.now()}: client ${client.role}:${
          client.uuid
        } sent message: ${msg}`,
      );
      console.warn(
        `${Timestamp.now()}: no recipient connected to server; message will be lost`,
      );
    } else {
      console.log(
        `${Timestamp.now()}: message from sender ${client.role}:${
          client.uuid
        } to recipient ${recipient.role.toString()}:${recipient.uuid}: ${msg}`,
      );
      recipient.ws.send(msg);
    }
  });

  ws.on("close", () => {
    console.log(
      `${Timestamp.now()}: client ${client.role}:${client.uuid} disconnected`,
    );
    clients = clients.filter((c) => c.uuid !== client.uuid);
    console.log(
      `${Timestamp.now()}: total connected clients = ${clients.length}`,
    );
  });
});

class Uuid {
  static generate(): string {
    /**
     * Generates a UUID using the native Web Crypto API.
     * We use a try/catch block for progressive enhancement. While modern
     * environments support crypto natively, crypto.randomUUID is restricted
     * to "Secure Contexts". It will be unavailable if the application is
     * ever served over unencrypted HTTP (non-localhost).
     * Note: If this fails in automated CI/CD test containers, ensure the
     * test environment supports/mocks the global crypto object.
     */
    try {
      return crypto.randomUUID();
    } catch {
      let randomValue: () => number;
      try {
        randomValue = () => crypto.getRandomValues(new Uint8Array(1))[0];
      } catch {
        throw new Error(
          "Uuid.generate(): crypto module not available to generate UUID",
        );
      }

      /**
       * attribution: https://stackoverflow.com/a/2117523
       * license: https://creativecommons.org/licenses/by-sa/4.0/
       * modifications: to work with TypeScript
       */
      return ((1e7).toString() + -1e3 + -4e3 + -8e3 + -1e11).replace(
        /[018]/g,
        (c) =>
          (Number(c) ^ (randomValue() & (15 >> (Number(c) / 4)))).toString(16),
      );
    }
  }
}
