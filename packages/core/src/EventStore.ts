import {
  M2Event,
  M2EventType,
  M2NodeNewEvent,
  M2NodePropertyChangeEvent,
} from "./M2Event";
import { Timer } from "./Timer";
import { M2EventTarget } from "./M2EventTarget";
import { M2Node } from "./M2Node";
import type { Layout } from "./Layout";
import { snapshotLayout } from "./LayoutSnapshot";
import { ImageManager } from "./ImageManager";
import { I18n } from "./I18n";
import { M2Error } from "./M2Error";

/**
 * Event store mode.
 */
export const EventStoreMode = {
  Disabled: "Disabled",
  Record: "Record",
  Replay: "Replay",
} as const;
export type EventStoreMode =
  (typeof EventStoreMode)[keyof typeof EventStoreMode];

export class EventStore {
  private events = new Array<M2Event<M2EventTarget>>();
  private replayBeginTimestamp = NaN;
  private firstTimestamp = NaN;
  replayThoughSequence = Number.MAX_VALUE;
  serializedEventsBeforeReplay = "";

  mode: EventStoreMode = EventStoreMode.Disabled;

  private serializeEvent(event: M2Event<object>): string {
    const target = event.target;
    const serializedTarget =
      target instanceof M2Node
        ? target.uuid
        : typeof target === "string"
          ? target
          : target instanceof Element
            ? target.nodeName
            : target instanceof ImageManager
              ? "ImageManager"
              : target instanceof I18n
                ? "I18n"
                : "object";
    const serializableEvent = { ...event, target: serializedTarget };

    /**
     * Copy the layout path so serialization never changes live options, even
     * if JSON.stringify throws. Only positional constraint keys contain node
     * references; strings, biases, and other fields retain their values.
     */
    if (event.type === M2EventType.NodeNew) {
      const nodeOptions = (event as M2NodeNewEvent).nodeOptions;
      const layout = nodeOptions?.layout;
      if (layout !== undefined) {
        return JSON.stringify({
          ...serializableEvent,
          nodeOptions: { ...nodeOptions, layout: snapshotLayout(layout) },
        });
      }
    }
    if (
      event.type === M2EventType.NodePropertyChange &&
      (event as M2NodePropertyChangeEvent).property === "layout"
    ) {
      return JSON.stringify({
        ...serializableEvent,
        value: snapshotLayout(
          (event as M2NodePropertyChangeEvent).value as Layout,
        ),
      });
    }
    return JSON.stringify(serializableEvent);
  }

  addEvent(event: M2Event<M2EventTarget>) {
    if (this.mode === EventStoreMode.Record) {
      /**
       * Typically, the sequence number is set here. However, if the event
       * is a "NodeNew" event, the sequence number was set previously. This
       * is to ensure that the sequence number for a constructor event is
       * given the right sequence number.
       */
      if (event.sequence === undefined) {
        event.sequence = m2c2Globals.eventSequence;
      }
      /**
       * Clone the event before saving it to the event store. We do this by
       * serializing the event to a string and then parsing it back into an
       * object.
       */
      const s = this.serializeEvent(event);
      this.events.push(JSON.parse(s) as M2Event<M2EventTarget>);
    }
  }

  addEvents(events: Array<M2Event<M2EventTarget>>) {
    events.forEach((event) => {
      this.addEvent(event);
    });
  }

  clearEvents() {
    this.events = [];
  }

  record() {
    this.mode = EventStoreMode.Record;
  }

  replay(events?: M2Event<M2EventTarget>[]) {
    if (events) {
      this.events = events;
    }

    if (this.events.length === 0) {
      if (this.serializedEventsBeforeReplay !== "") {
        this.events = JSON.parse(this.serializedEventsBeforeReplay);
      } else {
        console.log("Event store has no events to replay.");
        return;
      }
    }

    this.mode = EventStoreMode.Replay;
    this.replayBeginTimestamp = Timer.now();

    this.sortEventStore(this.events);

    if (this.serializedEventsBeforeReplay === "") {
      this.serializedEventsBeforeReplay = JSON.stringify(this.events);
    }
    this.firstTimestamp = this.events[0].timestamp;
    console.log(
      `Event store has ${this.events.length} events. Replay beginning.`,
    );

    const sequenceInput = document.getElementById("sequence-number");
    if (sequenceInput) {
      this.replayThoughSequence = parseInt(
        (sequenceInput as HTMLInputElement).value,
      );
    }
  }

  getEvents(): M2Event<M2EventTarget>[] {
    this.sortEventStore(this.events);
    return this.events;
  }

  dequeueEvents(timestamp: number): M2Event<M2EventTarget>[] {
    const events = new Array<M2Event<M2EventTarget>>();

    const replayTimestamp =
      timestamp - this.replayBeginTimestamp + this.firstTimestamp;

    while (
      this.events.length > 0 &&
      this.events[0].timestamp <= replayTimestamp
    ) {
      const event = this.events.shift();
      if (!event) {
        throw new M2Error("EventStore.dequeueEvents(): undefined event");
      }
      if (
        event.sequence !== undefined &&
        event.sequence > this.replayThoughSequence
      ) {
        continue;
      }
      events.push(event);
    }

    return events;
  }

  get eventQueueLength(): number {
    return this.events.length;
  }

  /**
   * Sorts the events in the event store.
   *
   * @remarks The events are sorted by sequence number in ascending order.
   */
  private sortEventStore(events: Array<M2Event<M2EventTarget>>) {
    events.sort((a, b) => {
      if (a.sequence === undefined || b.sequence === undefined) {
        throw new M2Error("EventStore.sortEventStore(): undefined sequence");
      }
      if (a.sequence !== b.sequence) {
        return a.sequence - b.sequence;
      }
      return 0;
    });
  }
}
