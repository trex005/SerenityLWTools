"use strict";
var LWSerenityEngine = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // lib/serenity-engine/index.ts
  var index_exports = {};
  __export(index_exports, {
    ENGINE_VERSION: () => ENGINE_VERSION,
    SerenityEngineError: () => SerenityEngineError,
    calculateShinysSnapshot: () => calculateShinysSnapshot,
    composeConfiguration: () => composeConfiguration,
    composeEventsForDate: () => composeEventsForDate,
    generateAgenda: () => generateAgenda,
    generateAgendaFromLayers: () => generateAgendaFromLayers,
    generateDailyReminders: () => generateDailyReminders,
    generateDailyRemindersFromLayers: () => generateDailyRemindersFromLayers,
    hotDealsForWeek: () => hotDealsForWeek,
    invoke: () => invoke,
    materializeRotatingEvent: () => materializeRotatingEvent,
    nextScheduleOccurrence: () => nextScheduleOccurrence,
    normalizeEventOperations: () => normalizeEventOperations,
    resolveEventRotations: () => resolveEventRotations,
    shinysForDate: () => shinysForDate,
    validateEventRotations: () => validateEventRotations,
    validateNormalizedEventOperations: () => validateNormalizedEventOperations
  });

  // lib/serenity-engine/errors.ts
  var SerenityEngineError = class extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
      this.name = "SerenityEngineError";
    }
  };
  var engineError = (code, message) => {
    throw new SerenityEngineError(code, message);
  };

  // lib/serenity-engine/core.ts
  var ENGINE_VERSION = "0.5.0";
  var DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
  var DAY_MS = 864e5;
  var WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  var dateKeyToDay = (dateKey) => {
    const match = DATE_KEY.exec(dateKey);
    if (!match) return engineError("INVALID_DATE", `Invalid date key ${JSON.stringify(dateKey)}`);
    const [year, month, day] = match.slice(1).map(Number);
    const timestamp = Date.UTC(year, month - 1, day);
    const parsed = new Date(timestamp);
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
      engineError("INVALID_DATE", `Invalid date key ${JSON.stringify(dateKey)}`);
    }
    return Math.floor(timestamp / DAY_MS);
  };
  var validateReportDateRange = (startDate, endDate) => {
    const start = dateKeyToDay(startDate);
    const end = dateKeyToDay(endDate);
    if (end < start) engineError("INVALID_DATE_RANGE", "Report startDate must not be after endDate");
    const inclusiveDays = end - start + 1;
    if (inclusiveDays > 366) engineError("LIMIT_EXCEEDED", "Reports are limited to 366 inclusive days");
    return inclusiveDays;
  };
  var dayToDateKey = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
  var addDateKeyDays = (dateKey, amount) => dayToDateKey(dateKeyToDay(dateKey) + Math.trunc(amount));
  var resolveRecurrenceDateKey = (startTag, offsetDays, tagConfig) => {
    const startDate = tagConfig.tags?.[startTag]?.startDate;
    if (!startDate) throw new Error(`No startDate found for tag "${startTag}" in tagConfig`);
    return addDateKeyDays(startDate.slice(0, 10), offsetDays);
  };
  var weekdayForDateKey = (dateKey) => WEEKDAYS[new Date(dateKeyToDay(dateKey) * DAY_MS).getUTCDay()];
  var occursInCycle = (targetDateKey, startDateKey, periodDays, onPeriods, offPeriods, allowedWeekdays, endDateKey) => {
    const targetDay = dateKeyToDay(targetDateKey);
    const startDay = dateKeyToDay(startDateKey);
    if (targetDay < startDay || endDateKey && targetDay > dateKeyToDay(endDateKey)) return false;
    const safePeriodDays = Math.max(Math.trunc(periodDays), 1);
    const effectiveOn = Math.max(Math.trunc(onPeriods), 0);
    const effectiveOff = Math.max(Math.trunc(offPeriods), 0);
    const cyclePeriods = effectiveOn + effectiveOff;
    const cycleDays = safePeriodDays * (cyclePeriods === 0 ? 1 : cyclePeriods);
    const position = ((targetDay - startDay) % cycleDays + cycleDays) % cycleDays;
    const inOnBlock = position < safePeriodDays * effectiveOn;
    return inOnBlock && (!allowedWeekdays?.length || allowedWeekdays.includes(weekdayForDateKey(targetDateKey)));
  };
  var eventOccursOnDate = (event, targetDateKey, tagConfig, adminModeView = false) => {
    if (!adminModeView) {
      const included = event.dateIncludeOverrides?.[targetDateKey];
      if (included === false) return false;
      const managed = event.shinysPhase === 0 || event.shinysPhase === 1 || event.shinysPhase === 2 || !!event.automation;
      if (included === true && !managed) return true;
    }
    const recurrence = event.recurrence;
    if (!recurrence || recurrence.type !== "days" && recurrence.type !== "weeks" && recurrence.type !== "month_end") return false;
    try {
      const start = resolveRecurrenceDateKey(recurrence.startTag, recurrence.startOffset, tagConfig);
      const end = recurrence.endOffset === void 0 ? void 0 : resolveRecurrenceDateKey(recurrence.startTag, recurrence.endOffset, tagConfig);
      if (recurrence.type === "month_end") {
        const day = dateKeyToDay(targetDateKey);
        if (day < dateKeyToDay(start) || end && day > dateKeyToDay(end)) return false;
        return new Date((day + 1) * DAY_MS).getUTCDate() === 1;
      }
      return occursInCycle(
        targetDateKey,
        start,
        recurrence.type === "days" ? 1 : 7,
        recurrence.onPeriods,
        recurrence.offPeriods,
        recurrence.daysOfWeek,
        end
      );
    } catch {
      return false;
    }
  };

  // lib/shinys-migration.ts
  var legacyPhases = /* @__PURE__ */ new Map([
    ["dfb867b9-9ffc-4a60-baf2-bd89a1d18681", 1],
    ["7662a10a-144e-4dc5-8ae7-4c8af78b9e12", 2],
    ["e5263084-2b0f-4289-9ed1-ede774a62176", 0],
    ["2a5daed2-47ba-4f1e-9995-22eaa753d57a", 0],
    ["348bd1b9-9b62-43ac-89a9-b19e4cc21c91", 1],
    ["7bc581e0-a47e-4fa8-8ac3-5f0ddcbff8e6", 2]
  ]);
  function legacyShinysPhase(id) {
    return typeof id === "string" ? legacyPhases.get(id) : void 0;
  }

  // lib/serenity-engine/shinys.ts
  var numericSort = (a, b) => a - b;
  var isServerId = (value) => Number.isSafeInteger(value) && Number(value) > 0;
  var isGroup = (value) => Array.isArray(value) && value.length === 2 && value.every(isServerId) && value[0] <= value[1];
  var phaseOfDay = (day) => (day % 3 + 3) % 3;
  var integerValue = (value) => typeof value === "number" || typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  function calculateShinysSnapshot(serverId, groups, servers) {
    if (!isServerId(serverId)) throw new Error("A positive integer server ID is required");
    if (!Array.isArray(groups) || !groups.every(isGroup)) throw new Error("Invalid server group: expected [first, last] integer ranges");
    if (!Array.isArray(servers)) throw new Error("Expected a server records array");
    const matches = groups.filter(([first2, last2]) => first2 <= serverId && serverId <= last2);
    if (matches.length !== 1) throw new Error(`Expected exactly one server group for server ${serverId}`);
    const ordered = [...groups].sort(([first2], [otherFirst]) => first2 - otherFirst);
    for (let index = 1; index < ordered.length; index++) {
      if (ordered[index][0] <= ordered[index - 1][1]) throw new Error("Server groups overlap");
    }
    const [first, last] = matches[0];
    if (last - first >= 1e4) throw new Error("Server group exceeds 10000 members");
    const openingDays = /* @__PURE__ */ new Map();
    for (const record of servers) {
      if (!record) continue;
      const id = integerValue(record.id);
      if (!isServerId(id) || id < first || id > last) continue;
      const opening = integerValue(record.timestamp);
      if (!Number.isSafeInteger(opening) || opening <= 0 || !Number.isFinite(new Date(opening).getTime())) continue;
      openingDays.set(id, Math.floor((opening - 72e5) / 864e5));
    }
    const phases = [[], [], []];
    const skipped = [];
    for (let id = first; id <= last; id++) {
      const day = openingDays.get(id);
      if (day === void 0) skipped.push(id);
      else phases[phaseOfDay(day)].push(id);
    }
    return { group: [first, last], phases, skipped };
  }
  var isSnapshot = (value) => {
    if (!isGroup(value?.group) || !Array.isArray(value.phases) || value.phases.length !== 3) return false;
    const [first, last] = value.group;
    const seen = /* @__PURE__ */ new Set();
    for (const ids of [...value.phases, value.skipped]) {
      if (!Array.isArray(ids)) return false;
      for (const id of ids) {
        if (!isServerId(id) || id < first || id > last || seen.has(id)) return false;
        seen.add(id);
      }
    }
    return seen.size === last - first + 1;
  };
  function resolveShinysSettings(layers) {
    let serverId;
    const explicit = /* @__PURE__ */ new Set();
    const snapshots = [];
    for (const layer of layers) {
      const settings = layer.config?.shinys;
      if (!settings) continue;
      if (isServerId(settings.serverId)) serverId = settings.serverId;
      if (Array.isArray(settings.excludedServers)) {
        for (const id of settings.excludedServers) if (isServerId(id)) explicit.add(id);
      }
      if (isSnapshot(settings.snapshot)) snapshots.push(settings.snapshot);
    }
    const explicitlyExcludedServers = [...explicit].sort(numericSort);
    if (serverId !== void 0) explicit.add(serverId);
    const snapshot = snapshots.reverse().find(({ group }) => serverId !== void 0 && group[0] <= serverId && serverId <= group[1]);
    return { serverId, snapshot, explicitlyExcludedServers, excludedServers: [...explicit].sort(numericSort) };
  }
  function formatShinysTitle(ids) {
    const sorted = [...new Set(ids)].sort(numericSort);
    if (!sorted.length) return "No SHINYs in this group today";
    const ranges = [];
    for (let index = 0; index < sorted.length; index++) {
      const first = sorted[index];
      while (sorted[index + 1] === sorted[index] + 1) index++;
      const last = sorted[index];
      ranges.push(first === last ? String(first) : `${first}-${last}`);
    }
    return `SHINYs in ${ranges.join(", ")}`;
  }
  var shinysPhaseServers = (settings, phase) => settings.snapshot?.phases[phase]?.filter((id) => !settings.excludedServers.includes(id)) ?? [];
  function materializeShinysEvent(event, phase, localTag, localStartDate, settings) {
    return {
      ...event,
      shinysPhase: phase,
      title: formatShinysTitle(shinysPhaseServers(settings, phase)),
      recurrence: {
        type: "days",
        startTag: localTag,
        startOffset: phaseOfDay(phase - dateKeyToDay(localStartDate)),
        onPeriods: 1,
        offPeriods: 2,
        daysOfWeek: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
      }
    };
  }

  // lib/serenity-engine/hot-deals-data.json
  var hot_deals_data_default = {
    in_season_weekly_rotation: {
      "1": [
        "heroWeaponBP",
        "energyLootQuest"
      ],
      "2": [
        "bountyHunter",
        "heroGrowthBP",
        "moonstone"
      ],
      "3": [
        "heroWeaponBP",
        "glitteringMarket",
        "overlordBP",
        "energyLootQuest"
      ],
      "4": [
        "bullseye",
        "droneBP",
        "moonstone"
      ],
      "5": [
        "totalMobilisation",
        "energyLootQuest"
      ],
      "6": [
        "heroWeaponBP",
        "bountyHunter",
        "heroGrowthBP",
        "moonstone"
      ],
      "7": [
        "glitteringMarket",
        "overlordBP",
        "energyLootQuest"
      ],
      "8": [
        "bullseye",
        "droneBP",
        "moonstone"
      ]
    },
    off_season_four_week_rotation: {
      "1": [
        "totalMobilisation",
        "energyLootQuest"
      ],
      "2": [
        "bountyHunter",
        "heroGrowthBP",
        "moonstone"
      ],
      "3": [
        "glitteringMarket",
        "overlordBP",
        "energyLootQuest"
      ],
      "4": [
        "bullseye",
        "droneBP",
        "moonstone"
      ]
    }
  };

  // lib/serenity-engine/event-rotations.ts
  var legacy = /* @__PURE__ */ new Map([
    ["ev-1739556688004", { type: "alternating", event: "zombie" }],
    ["ev-1739556987954", { type: "alternating", event: "trial" }],
    ["ev-1739556818565", { type: "alternating", event: "doomsday" }],
    ["ev-1740278810425", { type: "alternating", event: "rampage" }],
    ["151805d5-5c6a-4cc0-a62b-9ab90c54d5a0", { type: "alternating", event: "zombie-stamina" }],
    ["bbfaaf83-8941-4591-a7a8-40d344b44b3b", { type: "alternating", event: "trial-stamina" }],
    ["41b7230f-eac7-478d-8f95-2955050d1da0", { type: "hot-deal", event: "bullseye" }],
    ["fe4d455d-6f36-45b2-92c2-24c32521473f", { type: "hot-deal", event: "glitteringMarket", variant: "before-final-day" }],
    ["226d3b1b-ce75-444f-ac11-5ee3fe3af4b4", { type: "hot-deal", event: "bountyHunter" }],
    ["a977dd2f-9247-4c5b-bab1-5956e0a8e974", { type: "hot-deal", event: "glitteringMarket", variant: "final-day" }],
    ["6e7e34c6-751b-4ab6-8835-07550612f5a9", { type: "hot-deal", event: "glitteringMarket", variant: "first-day" }],
    ["92893585-69e4-4b01-bb25-2f4ede6ae5b5", { type: "hot-deal", event: "bountyHunter", variant: "final-day" }]
  ]);
  function eventAutomation(event) {
    if (event.automation === null) return void 0;
    const value = event.automation ?? legacy.get(String(event.id));
    if (!value || typeof value !== "object") return void 0;
    const automation = value;
    return automation.type === "hot-deal" || automation.type === "alternating" ? automation : void 0;
  }
  function validateEventRotations(value, config) {
    for (const [name, settings] of Object.entries(value)) {
      if (name !== "hotDeals" && name !== "alternating") throw new Error(`Unknown rotation ${name}`);
      if (settings === null || settings === void 0) continue;
      if (!settings || typeof settings !== "object" || !Number.isSafeInteger(settings.startOffset)) throw new Error(`Invalid ${name} reference`);
      const reference = resolveRecurrenceDateKey(settings.startTag, settings.startOffset, config);
      if (weekdayForDateKey(reference) !== "monday") throw new Error(`${name} reference must be a Monday in server time`);
      if (name === "hotDeals") {
        const hot = settings;
        if (!(hot.mode === "season" || hot.mode === "offseason") || !Number.isInteger(hot.week) || hot.week < 1 || hot.week > (hot.mode === "season" ? 8 : 4)) throw new Error("Choose a valid Hot Deals mode and reference week");
        if (hot.season !== void 0 && (!Number.isSafeInteger(hot.season) || hot.season < 1)) throw new Error("Season must be a positive integer");
      } else if (settings.first !== "zombie" && settings.first !== "trial") throw new Error("Choose the reference week's alternating event");
    }
  }
  function resolveEventRotations(layers, config, date) {
    const day = dateKeyToDay(date);
    const result = {};
    for (const layer of layers) {
      const own2 = layer.config?.tags?.[layer.tag];
      const contextual = config.tags?.[layer.tag];
      const start = contextual?.startDate ?? own2?.startDate;
      const end = contextual && Object.prototype.hasOwnProperty.call(contextual, "endDate") ? contextual.endDate : own2?.endDate;
      if (!start || day < dateKeyToDay(start) || end && day > dateKeyToDay(end)) continue;
      const rotations = layer.config?.eventRotations;
      if (!rotations) continue;
      Object.assign(result, rotations);
    }
    validateEventRotations(result, config);
    return result;
  }
  function hotDealsForWeek(settings, week) {
    const inSeason = settings.mode === "season" && week >= 1 && week <= 8;
    const postWeek = settings.mode === "season" ? week - 8 : week;
    if (settings.mode === "season" && !inSeason && postWeek < 1) return [];
    const table = inSeason ? hot_deals_data_default.in_season_weekly_rotation : hot_deals_data_default.off_season_four_week_rotation;
    const index = inSeason ? week : ((postWeek - 1) % 4 + 4) % 4 + 1;
    let events = [...table[String(index)]];
    if (settings.season === 2) {
      if (inSeason && (week === 2 || week === 3)) events = events.map((event) => event === "bountyHunter" ? "glitteringMarket" : event === "glitteringMarket" ? "bountyHunter" : event);
      if (!inSeason && postWeek === 6) events.push("overlordBP");
      if (!inSeason && postWeek === 7) events = events.filter((event) => event !== "overlordBP");
    }
    const season = settings.season ?? 3;
    if (season < 2 || season === 2 && (inSeason || 56 + (postWeek - 1) * 7 + 1 < 89)) events = events.filter((event) => event !== "overlordBP");
    return events;
  }
  var allDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  var hotDays = {
    bullseye: allDays.slice(1, 6),
    bountyHunter: allDays.slice(1),
    glitteringMarket: allDays.slice(1),
    totalMobilisation: allDays.slice(1),
    energyLootQuest: allDays,
    moonstone: allDays,
    heroGrowthBP: allDays,
    overlordBP: allDays,
    droneBP: allDays
  };
  function materializeRotatingEvent(event, settings, date, localTag, config) {
    const automation = eventAutomation(event);
    if (!automation) return event;
    const rotation = automation.type === "hot-deal" ? settings.hotDeals : settings.alternating;
    if (rotation === void 0) return event;
    if (rotation === null) return { ...event, automation, recurrence: { type: "none" } };
    const day = dateKeyToDay(date);
    const reference = dateKeyToDay(resolveRecurrenceDateKey(rotation.startTag, rotation.startOffset, config));
    const deltaWeeks = Math.floor((day - reference) / 7);
    const monday = addDateKeyDays(resolveRecurrenceDateKey(rotation.startTag, rotation.startOffset, config), deltaWeeks * 7);
    let days;
    if (automation.type === "hot-deal") {
      const hot = rotation;
      days = hotDealsForWeek(hot, hot.week + deltaWeeks).includes(automation.event) ? hotDays[automation.event] ?? [] : [];
      if (days.length && automation.variant === "first-day") days = [days[0]];
      if (days.length && automation.variant === "final-day") days = [days[days.length - 1]];
      if (days.length && automation.variant === "before-final-day") days = days.slice(0, -1);
    } else {
      const first = rotation.first;
      const zombie = (deltaWeeks % 2 + 2) % 2 === 0 === (first === "zombie");
      const matches = zombie ? ["zombie", "rampage", "zombie-stamina"] : ["trial", "doomsday", "trial-stamina"];
      days = !matches.includes(automation.event) ? [] : automation.event.endsWith("stamina") ? ["tuesday"] : ["rampage", "doomsday"].includes(automation.event) ? ["sunday"] : ["wednesday", "thursday", "friday"];
    }
    const localStart = config.tags?.[localTag]?.startDate;
    if (!localStart) throw new Error(`Missing alliance start date for ${localTag}`);
    const offset = dateKeyToDay(monday) - dateKeyToDay(localStart);
    return { ...event, automation, recurrence: {
      type: "days",
      startTag: localTag,
      startOffset: Math.max(offset, 0),
      endOffset: offset + 6,
      onPeriods: days.length ? 1 : 0,
      offPeriods: 0,
      daysOfWeek: days
    } };
  }

  // lib/serenity-engine/event-operations.ts
  var own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  var isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  var clone = (value) => JSON.parse(JSON.stringify(value));
  var UNSAFE_SEGMENTS = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
  var normalizedValidationCache = /* @__PURE__ */ new WeakMap();
  var assertId = (value, context) => {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${context} must have a non-empty string id`);
    return value;
  };
  var assertJsonValue = (value, context) => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => assertJsonValue(item, `${context}[${index}]`));
      return;
    }
    if (isObject(value)) {
      for (const [key, item] of Object.entries(value)) {
        if (UNSAFE_SEGMENTS.has(key)) throw new Error(`${context} contains unsafe object key ${JSON.stringify(key)}`);
        assertJsonValue(item, `${context}.${key}`);
      }
      return;
    }
    throw new Error(`${context} must contain only JSON values`);
  };
  var decodeJsonPointer = (pointer) => {
    if (typeof pointer !== "string" || pointer === "" || !pointer.startsWith("/")) {
      throw new Error(`Override pointer ${JSON.stringify(pointer)} must be a non-root RFC 6901 JSON Pointer`);
    }
    return pointer.slice(1).split("/").map((encoded) => {
      if (/~(?:[^01]|$)/.test(encoded)) throw new Error(`Invalid JSON Pointer escape in ${JSON.stringify(pointer)}`);
      const segment = encoded.replace(/~1/g, "/").replace(/~0/g, "~");
      if (UNSAFE_SEGMENTS.has(segment)) throw new Error(`Unsafe JSON Pointer segment ${JSON.stringify(segment)}`);
      return segment;
    });
  };
  var overlaps = (left, right) => {
    const length = Math.min(left.length, right.length);
    return left.slice(0, length).every((segment, index) => segment === right[index]);
  };
  var validatePointers = (set, remove, id) => {
    const pointers = [...Object.keys(set), ...remove];
    const decoded = pointers.map(decodeJsonPointer);
    decoded.forEach((segments, index) => {
      if (segments[0] === "id") throw new Error(`Override for ${JSON.stringify(id)} cannot change /id`);
      for (let other = index + 1; other < decoded.length; other += 1) {
        if (overlaps(segments, decoded[other])) {
          throw new Error(`Override for ${JSON.stringify(id)} has overlapping pointers ${JSON.stringify(pointers[index])} and ${JSON.stringify(pointers[other])}`);
        }
      }
    });
  };
  var normalizeEventOperationsUnsafe = (document) => {
    if (!isObject(document) || document.schemaVersion !== 2 || !Array.isArray(document.operations)) {
      throw new Error("Event document must use schemaVersion 2 and an operations array");
    }
    if (document.operations.length > 1e4) throw new Error("An event layer cannot contain more than 10000 operations");
    if (own(document, "events")) throw new Error("Event document cannot mix version 2 operations with legacy events");
    const normalized = {
      ownedEventsById: /* @__PURE__ */ Object.create(null),
      inheritedOverridesById: /* @__PURE__ */ Object.create(null),
      inheritedDeletedIds: []
    };
    const ids = /* @__PURE__ */ new Set();
    for (const raw of document.operations) {
      if (!isObject(raw) || !["owned", "override", "delete"].includes(String(raw.kind))) {
        throw new Error(`Unknown or malformed event operation kind ${JSON.stringify(raw && raw.kind)}`);
      }
      let id;
      if (raw.kind === "owned") {
        if (!isObject(raw.event)) throw new Error("Owned operation must contain a complete event object");
        id = assertId(raw.event.id, "Owned event");
        if (typeof raw.event.title !== "string" || !raw.event.title.trim()) {
          throw new Error(`Owned event ${JSON.stringify(id)} must have a non-empty title`);
        }
        assertJsonValue(raw.event, `Owned event ${JSON.stringify(id)}`);
        normalized.ownedEventsById[id] = clone(raw.event);
      } else if (raw.kind === "override") {
        id = assertId(raw.id, "Override operation");
        if (!isObject(raw.set)) throw new Error(`Override for ${JSON.stringify(id)} must contain a set object`);
        const remove = raw.remove === void 0 ? [] : raw.remove;
        if (!Array.isArray(remove) || remove.some((pointer) => typeof pointer !== "string")) {
          throw new Error(`Override for ${JSON.stringify(id)} remove must be an array of pointers`);
        }
        validatePointers(raw.set, remove, id);
        assertJsonValue(raw.set, `Override for ${JSON.stringify(id)} set`);
        normalized.inheritedOverridesById[id] = {
          setByPointer: clone(raw.set),
          removePointers: [...remove]
        };
      } else {
        id = assertId(raw.id, "Delete operation");
        normalized.inheritedDeletedIds.push(id);
      }
      if (ids.has(id)) throw new Error(`Layer has more than one operation for event ${JSON.stringify(id)}`);
      ids.add(id);
    }
    return normalized;
  };
  var normalizeEventOperations = (document) => {
    try {
      return normalizeEventOperationsUnsafe(document);
    } catch (error) {
      if (error instanceof SerenityEngineError) throw error;
      throw new SerenityEngineError(
        /more than 10000/.test(error instanceof Error ? error.message : "") ? "LIMIT_EXCEEDED" : "INVALID_EVENT_OPERATIONS",
        error instanceof Error ? error.message : String(error)
      );
    }
  };
  var validateNormalizedEventOperations = (value) => {
    try {
      if (!isObject(value) || !isObject(value.ownedEventsById) || !isObject(value.inheritedOverridesById) || !Array.isArray(value.inheritedDeletedIds)) {
        throw new Error("Normalized event operations must contain owned, override, and deleted collections");
      }
      const cached = normalizedValidationCache.get(value);
      if (cached) return cached;
      const operations = [];
      for (const [id, event] of Object.entries(value.ownedEventsById)) {
        if (!isObject(event) || event.id !== id) throw new Error(`Owned event map key ${JSON.stringify(id)} must match event.id`);
        operations.push({ kind: "owned", event });
      }
      for (const [id, operation] of Object.entries(value.inheritedOverridesById)) {
        if (!isObject(operation) || !isObject(operation.setByPointer) || !Array.isArray(operation.removePointers)) {
          throw new Error(`Malformed normalized override for ${JSON.stringify(id)}`);
        }
        operations.push({
          kind: "override",
          id,
          set: operation.setByPointer,
          remove: operation.removePointers
        });
      }
      for (const id of value.inheritedDeletedIds) operations.push({ kind: "delete", id });
      const normalized = normalizeEventOperations({ schemaVersion: 2, operations });
      normalizedValidationCache.set(value, normalized);
      return normalized;
    } catch (error) {
      if (error instanceof SerenityEngineError) throw error;
      throw new SerenityEngineError("INVALID_EVENT_OPERATIONS", error instanceof Error ? error.message : String(error));
    }
  };
  var arrayIndex = (segment, length, allowAppend) => {
    if (allowAppend && segment === "-") return length;
    if (!/^(0|[1-9]\d*)$/.test(segment)) return null;
    return Number(segment);
  };
  var setByJsonPointer = (target, pointer, value) => {
    const segments = decodeJsonPointer(pointer);
    let cursor = target;
    for (let index = 0; index < segments.length - 1; index += 1) {
      const segment = segments[index];
      const nextSegment = segments[index + 1];
      if (Array.isArray(cursor)) {
        const position = arrayIndex(segment, cursor.length, false);
        if (position === null || position >= cursor.length) throw new Error(`JSON Pointer parent does not exist: ${JSON.stringify(pointer)}`);
        if (cursor[position] === null || typeof cursor[position] !== "object") {
          cursor[position] = /^(0|[1-9]\d*|-)$/.test(nextSegment) ? [] : {};
        }
        cursor = cursor[position];
      } else if (isObject(cursor)) {
        if (!isObject(cursor[segment]) && !Array.isArray(cursor[segment])) {
          cursor[segment] = /^(0|[1-9]\d*|-)$/.test(nextSegment) ? [] : {};
        }
        cursor = cursor[segment];
      } else throw new Error(`JSON Pointer cannot traverse a scalar: ${JSON.stringify(pointer)}`);
    }
    const final = segments[segments.length - 1];
    if (Array.isArray(cursor)) {
      const position = arrayIndex(final, cursor.length, true);
      if (position === null || position > cursor.length) throw new Error(`Invalid array JSON Pointer ${JSON.stringify(pointer)}`);
      cursor[position] = clone(value);
    } else if (isObject(cursor)) cursor[final] = clone(value);
    else throw new Error(`JSON Pointer cannot address a scalar: ${JSON.stringify(pointer)}`);
  };
  var removeByJsonPointer = (target, pointer) => {
    const segments = decodeJsonPointer(pointer);
    let cursor = target;
    for (const segment of segments.slice(0, -1)) {
      if (Array.isArray(cursor)) {
        const position = arrayIndex(segment, cursor.length, false);
        if (position === null || position >= cursor.length) return;
        cursor = cursor[position];
      } else if (isObject(cursor) && own(cursor, segment)) cursor = cursor[segment];
      else return;
    }
    const final = segments[segments.length - 1];
    if (Array.isArray(cursor)) {
      const position = arrayIndex(final, cursor.length, false);
      if (position !== null && position < cursor.length) cursor.splice(position, 1);
    } else if (isObject(cursor)) delete cursor[final];
  };
  var applyJsonPointerOverride = (event, operation) => {
    const result = clone(event);
    for (const [pointer, value] of Object.entries(operation.setByPointer)) setByJsonPointer(result, pointer, value);
    for (const pointer of operation.removePointers) removeByJsonPointer(result, pointer);
    return result;
  };

  // lib/serenity-engine/composition.ts
  var isObject2 = (value) => Object.prototype.toString.call(value) === "[object Object]";
  var clone2 = (value) => JSON.parse(JSON.stringify(value));
  var deepMergeJson = (base, patch) => {
    if (patch == null) return base ?? {};
    if (base == null || !isObject2(base) || !isObject2(patch)) return clone2(patch);
    const result = { ...base };
    for (const key of Object.keys(patch)) {
      const next = patch[key];
      const previous = base[key];
      if (Array.isArray(next)) result[key] = clone2(next);
      else if (isObject2(next)) result[key] = deepMergeJson(isObject2(previous) ? previous : {}, next);
      else result[key] = next;
    }
    return result;
  };
  var idMap = (items = []) => Object.fromEntries(
    items.filter((item) => item && typeof item.id === "string").map((item) => [item.id, clone2(item)])
  );
  var applyOverrideSnapshot = (current, snapshot) => {
    if (!snapshot) return current;
    const result = snapshot.legacyItems?.length ? idMap(snapshot.legacyItems) : { ...current };
    for (const [id, patch] of Object.entries(snapshot.overridesById ?? {})) {
      result[id] = deepMergeJson(result[id], patch);
    }
    for (const id of snapshot.deletedIds ?? []) delete result[id];
    return result;
  };
  var mergeItemLayer = (inherited, items, tombstones = [], requireTitleForNew = false) => {
    const result = { ...inherited };
    for (const [id, patch] of Object.entries(items)) {
      if (requireTitleForNew && !result[id] && typeof patch?.title !== "string") continue;
      result[id] = deepMergeJson(result[id], patch);
    }
    for (const id of tombstones) delete result[id];
    return result;
  };
  var composeConfiguration = (layers) => {
    let config = {};
    let events = {};
    let tips = {};
    for (const layer of layers) {
      config = deepMergeJson(config, layer.config ?? {});
      const layerEvents = applyOverrideSnapshot(idMap(layer.events), layer.eventOverrides);
      const eventDeletes = /* @__PURE__ */ new Set([...layer.eventTombstones ?? [], ...layer.eventOverrides?.deletedIds ?? []]);
      events = mergeItemLayer(events, layerEvents, eventDeletes, true);
      const layerTips = applyOverrideSnapshot(idMap(layer.tips), layer.tipOverrides);
      const tipDeletes = /* @__PURE__ */ new Set([...layer.tipTombstones ?? [], ...layer.tipOverrides?.deletedIds ?? []]);
      tips = mergeItemLayer(tips, layerTips, tipDeletes);
    }
    return { tagConfig: config, events: Object.values(events), tips: Object.values(tips) };
  };
  var managedPhase = (event) => {
    if (!event) return void 0;
    const phase = event.shinysPhase ?? legacyShinysPhase(event.id);
    return phase === 0 || phase === 1 || phase === 2 ? phase : void 0;
  };
  var assertTagMetadata = (value, tag, context) => {
    if (!isObject2(value)) throw new Error(`${context} metadata for tag ${JSON.stringify(tag)} must be an object`);
    return value;
  };
  var optionalDate = (value, field, tag) => {
    if (value === void 0) return void 0;
    if (typeof value !== "string") throw new Error(`${field} for tag ${JSON.stringify(tag)} must be a YYYY-MM-DD date`);
    dateKeyToDay(value);
    if (value.length !== 10) throw new Error(`${field} for tag ${JSON.stringify(tag)} must be a YYYY-MM-DD date`);
    return value;
  };
  var emptyOperations = () => ({
    ownedEventsById: /* @__PURE__ */ Object.create(null),
    inheritedOverridesById: /* @__PURE__ */ Object.create(null),
    inheritedDeletedIds: []
  });
  var composeEventsForDate = ({
    layers,
    date,
    localTag
  }) => {
    dateKeyToDay(date);
    if (!layers.length) engineError("INVALID_LAYERS", "Date-aware composition requires at least one configuration layer");
    if (layers.length > 33) engineError("LIMIT_EXCEEDED", "Date-aware composition supports at most 32 parents plus the local layer");
    const effectiveLocalTag = localTag ?? layers[layers.length - 1].tag;
    if (layers[layers.length - 1].tag !== effectiveLocalTag) {
      throw new Error(`Local tag ${JSON.stringify(effectiveLocalTag)} must be the final root-to-leaf layer`);
    }
    const layerTags = /* @__PURE__ */ new Set();
    const selfMetadata = /* @__PURE__ */ Object.create(null);
    let tagConfig = {};
    for (const layer of layers) {
      if (!/^[A-Za-z0-9_-]+$/.test(layer.tag) || layerTags.has(layer.tag)) {
        throw new Error(`Duplicate or unsafe configuration layer tag ${JSON.stringify(layer.tag)}`);
      }
      layerTags.add(layer.tag);
      const ownTags = layer.config?.tags;
      const self = assertTagMetadata(ownTags?.[layer.tag], layer.tag, "Self");
      optionalDate(self.startDate, "Self startDate", layer.tag);
      if (self.startDate === void 0) throw new Error(`Missing required self startDate for tag ${JSON.stringify(layer.tag)}`);
      if (self.endDate !== void 0 && self.endDate !== null) optionalDate(self.endDate, "Self endDate", layer.tag);
      selfMetadata[layer.tag] = self;
      tagConfig = deepMergeJson(tagConfig, layer.config ?? {});
    }
    const activeSourceTags = [];
    const shinys = resolveShinysSettings(layers);
    const effectiveEvents = /* @__PURE__ */ Object.create(null);
    const sourceTagById = /* @__PURE__ */ Object.create(null);
    for (const layer of layers) {
      const contextualRaw = tagConfig.tags?.[layer.tag];
      if (contextualRaw === null) throw new Error(`Contextual metadata for tag ${JSON.stringify(layer.tag)} cannot be null`);
      const contextual = contextualRaw === void 0 ? selfMetadata[layer.tag] : assertTagMetadata(contextualRaw, layer.tag, "Contextual");
      if (Object.prototype.hasOwnProperty.call(contextual, "startDate") && contextual.startDate === null) {
        throw new Error(`Contextual startDate for tag ${JSON.stringify(layer.tag)} cannot be null`);
      }
      const start = optionalDate(contextual.startDate ?? selfMetadata[layer.tag].startDate, "Effective startDate", layer.tag);
      let end;
      if (Object.prototype.hasOwnProperty.call(contextual, "endDate")) {
        end = contextual.endDate === null ? void 0 : optionalDate(contextual.endDate, "Effective endDate", layer.tag);
      } else if (selfMetadata[layer.tag].endDate !== null) {
        end = optionalDate(selfMetadata[layer.tag].endDate, "Effective endDate", layer.tag);
      }
      if (end && dateKeyToDay(end) < dateKeyToDay(start)) {
        throw new Error(`Effective endDate precedes startDate for tag ${JSON.stringify(layer.tag)}`);
      }
      const active = layer.tag === effectiveLocalTag || dateKeyToDay(start) <= dateKeyToDay(date) && (!end || dateKeyToDay(date) <= dateKeyToDay(end));
      if (!active && !shinys.snapshot) continue;
      if (active) activeSourceTags.push(layer.tag);
      const operations = validateNormalizedEventOperations(layer.eventOperations ?? emptyOperations());
      const operationCount = Object.keys(operations.ownedEventsById).length + Object.keys(operations.inheritedOverridesById).length + operations.inheritedDeletedIds.length;
      if (operationCount > 1e4) engineError("LIMIT_EXCEEDED", `Event layer ${JSON.stringify(layer.tag)} exceeds 10000 operations`);
      const lowerIds = new Set(Object.keys(effectiveEvents).filter((id) => active || managedPhase(effectiveEvents[id]) !== void 0));
      for (const [id, event] of Object.entries(operations.ownedEventsById)) {
        if (!active && managedPhase(event) === void 0) continue;
        effectiveEvents[id] = clone2(event);
        sourceTagById[id] = layer.tag;
      }
      for (const [id, operation] of Object.entries(operations.inheritedOverridesById)) {
        if (lowerIds.has(id)) effectiveEvents[id] = applyJsonPointerOverride(effectiveEvents[id], operation);
      }
      for (const id of operations.inheritedDeletedIds) {
        if (lowerIds.has(id)) {
          delete effectiveEvents[id];
          delete sourceTagById[id];
        }
      }
    }
    if (shinys.snapshot) {
      const localStartDate = tagConfig.tags[effectiveLocalTag].startDate;
      for (const [id, event] of Object.entries(effectiveEvents)) {
        const phase = managedPhase(event);
        if (phase !== void 0) effectiveEvents[id] = materializeShinysEvent(event, phase, effectiveLocalTag, localStartDate, shinys);
      }
    }
    const rotations = dateKeyToDay(date) < dateKeyToDay(tagConfig.tags[effectiveLocalTag].startDate) ? { hotDeals: null, alternating: null } : resolveEventRotations(layers, tagConfig, date);
    for (const [id, event] of Object.entries(effectiveEvents)) {
      effectiveEvents[id] = materializeRotatingEvent(event, rotations, date, effectiveLocalTag, tagConfig);
    }
    return {
      tagConfig,
      events: Object.values(effectiveEvents),
      activeSourceTags,
      sourceTagById,
      localOwnedIds: Object.entries(sourceTagById).filter(([, tag]) => tag === effectiveLocalTag).map(([id]) => id)
    };
  };
  function shinysForDate(input) {
    const { tagConfig, events } = composeEventsForDate(input);
    const settings = resolveShinysSettings(input.layers);
    const weekday = weekdayForDateKey(input.date);
    const servers = /* @__PURE__ */ new Set();
    for (const event of events) {
      const phase = managedPhase(event);
      if (phase === void 0 || event.archived || !eventOccursOnDate(event, input.date, tagConfig)) continue;
      const dateOverride = event.dateOverrides?.[input.date];
      const variation = event.variations?.[weekday];
      if (dateOverride?.hidden === true || variation?.hidden === true) continue;
      for (const id of shinysPhaseServers(settings, phase)) servers.add(id);
    }
    return { servers: [...servers].sort((a, b) => a - b) };
  }

  // lib/serenity-engine/reports/reminders.ts
  var BULLET_PREFIX = "\u2022 ";
  var effectiveValue = (event, dateKey, weekday, property) => {
    const dateValue = event?.dateOverrides?.[dateKey]?.[property];
    if (dateValue !== void 0) return dateValue;
    const variationValue = event?.variations?.[weekday]?.[property];
    return variationValue !== void 0 ? variationValue : event?.[property];
  };
  var visibleEvents = (events, dateKey, tagConfig) => {
    const weekday = weekdayForDateKey(dateKey);
    return events.filter((event) => {
      if (!event || event.archived || !eventOccursOnDate(event, dateKey, tagConfig)) return false;
      if (event.dateOverrides?.[dateKey]?.hidden === true) return false;
      if (event.variations?.[weekday]?.hidden === true) return false;
      return event.dateIncludeOverrides?.[dateKey] !== false;
    });
  };
  var reminderLine = (event, dateKey) => {
    const weekday = weekdayForDateKey(dateKey);
    const rawTitle = effectiveValue(event, dateKey, weekday, "title") ?? event.title ?? "Untitled event";
    const title = typeof rawTitle === "string" ? rawTitle.trim() || "Untitled event" : "Untitled event";
    const rawStart = effectiveValue(event, dateKey, weekday, "startTime");
    const startTime = typeof rawStart === "string" ? rawStart.trim() : "";
    const rawAllDay = effectiveValue(event, dateKey, weekday, "isAllDay");
    const isAllDay = typeof rawAllDay === "boolean" ? rawAllDay : false;
    const hasTimedStart = Boolean(startTime) && !isAllDay;
    return {
      event,
      line: `${hasTimedStart ? `${startTime} - ` : BULLET_PREFIX}${title}`,
      title,
      startTime,
      hasTimedStart
    };
  };
  var compareLines = (a, b) => {
    if (a.hasTimedStart !== b.hasTimedStart) return a.hasTimedStart ? -1 : 1;
    if (a.hasTimedStart) {
      const time = a.startTime.localeCompare(b.startTime);
      if (time) return time;
    } else {
      const order = (Number.isFinite(a.event?.order_value) ? a.event.order_value : 0) - (Number.isFinite(b.event?.order_value) ? b.event.order_value : 0);
      if (order) return order;
    }
    const title = a.title.localeCompare(b.title, void 0, { sensitivity: "base" });
    return title || String(a.event?.id ?? "").localeCompare(String(b.event?.id ?? ""));
  };
  var duration = (totalMinutes) => {
    if (totalMinutes <= 0) return "0 minutes";
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const parts2 = [];
    if (hours) parts2.push(`${hours} hour${hours === 1 ? "" : "s"}`);
    if (minutes) parts2.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
    return parts2.join(" ");
  };
  var generateDailyReminders = ({
    events,
    tagConfig,
    reportDate,
    minutesUntilReset
  }) => {
    const tomorrow = addDateKeyDays(reportDate, 1);
    const todayEvents = visibleEvents(events, reportDate, tagConfig);
    const tomorrowEvents = visibleEvents(events, tomorrow, tagConfig);
    const select = (items, dateKey, property) => items.filter((event) => Boolean(effectiveValue(event, dateKey, weekdayForDateKey(dateKey), property))).map((event) => reminderLine(event, dateKey)).sort(compareLines).map(({ line }) => line);
    const dayReminders = select(todayEvents, reportDate, "remindEndOfDay");
    const tomorrowReminders = select(tomorrowEvents, tomorrow, "remindTomorrow");
    const sections = [`Reset in ${duration(minutesUntilReset)}!`];
    if (tomorrowReminders.length) sections.push(`Tomorrow:
${tomorrowReminders.join("\n")}`);
    if (dayReminders.length) sections.push(`Reminders:
${dayReminders.join("\n")}`);
    return {
      content: sections.join("\n\n"),
      dayReminders,
      tomorrowReminders,
      todayEventCount: todayEvents.length,
      tomorrowEventCount: tomorrowEvents.length
    };
  };
  var generateDailyRemindersFromLayers = ({
    layers,
    localTag,
    reportDate,
    minutesUntilReset
  }) => {
    const tomorrow = addDateKeyDays(reportDate, 1);
    const todayComposition = composeEventsForDate({ layers, localTag, date: reportDate });
    const tomorrowComposition = composeEventsForDate({ layers, localTag, date: tomorrow });
    const today = visibleEvents(todayComposition.events, reportDate, todayComposition.tagConfig);
    const next = visibleEvents(tomorrowComposition.events, tomorrow, tomorrowComposition.tagConfig);
    const select = (items, dateKey, property) => items.filter((event) => Boolean(effectiveValue(event, dateKey, weekdayForDateKey(dateKey), property))).map((event) => reminderLine(event, dateKey)).sort(compareLines).map(({ line }) => line);
    const dayReminders = select(today, reportDate, "remindEndOfDay");
    const tomorrowReminders = select(next, tomorrow, "remindTomorrow");
    const sections = [`Reset in ${duration(minutesUntilReset)}!`];
    if (tomorrowReminders.length) sections.push(`Tomorrow:
${tomorrowReminders.join("\n")}`);
    if (dayReminders.length) sections.push(`Reminders:
${dayReminders.join("\n")}`);
    return {
      content: sections.join("\n\n"),
      dayReminders,
      tomorrowReminders,
      todayEventCount: today.length,
      tomorrowEventCount: next.length
    };
  };

  // lib/serenity-engine/reports/agenda.ts
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var WEEKDAYS2 = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var parts = (dateKey) => {
    const [year, month, day] = dateKey.split("-").map(Number);
    return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
  };
  var shortDate = (dateKey, withYear = false) => {
    const value = parts(dateKey);
    return `${MONTHS[value.month - 1]} ${value.day}${withYear ? `, ${value.year}` : ""}`;
  };
  var dayHeader = (dateKey) => {
    const value = parts(dateKey);
    return `${WEEKDAYS2[value.weekday]}, ${MONTHS[value.month - 1]} ${value.day}`;
  };
  var formatIndentedDescription = (description) => description ? description.split("\n").map((line) => `  ${line}`).join("\n") : "";
  var hashString = (value) => {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) hash = (hash << 5) - hash + value.charCodeAt(index) | 0;
    return String(hash);
  };
  var effectiveValue2 = (event, property, weekday, dateKey) => {
    const dateValue = event.dateOverrides?.[dateKey]?.[property];
    if (dateValue !== void 0) return dateValue;
    const variationValue = event.variations?.[weekday]?.[property];
    return variationValue !== void 0 ? variationValue : event[property];
  };
  var includedOnDate = (event, dateKey, tagConfig) => {
    if (!event || event.archived || event.includeInBriefing === false) return false;
    if (!eventOccursOnDate(event, dateKey, tagConfig)) return false;
    const weekday = weekdayForDateKey(dateKey);
    if (event.dateOverrides?.[dateKey]?.hidden === true) return false;
    if (event.variations?.[weekday]?.hidden === true) return false;
    return event.dateIncludeOverrides?.[dateKey] !== false;
  };
  var orderValue = (event) => Number.isFinite(event?.order_value) ? event.order_value : 0;
  var eventTitle = (event) => typeof event?.title === "string" && event.title.trim() ? event.title : event?.id ? `[Untitled event: ${event.id}]` : "[Untitled event]";
  var compareForDate = (a, b, weekday, dateKey) => {
    const aAllDay = Boolean(effectiveValue2(a, "isAllDay", weekday, dateKey));
    const bAllDay = Boolean(effectiveValue2(b, "isAllDay", weekday, dateKey));
    if (aAllDay !== bAllDay) return aAllDay ? 1 : -1;
    if (!aAllDay) {
      const time = String(effectiveValue2(a, "startTime", weekday, dateKey) || "00:00").localeCompare(String(effectiveValue2(b, "startTime", weekday, dateKey) || "00:00"));
      if (time) return time;
    } else {
      const order = orderValue(a) - orderValue(b);
      if (order) return order;
      const title = eventTitle(a).localeCompare(eventTitle(b), void 0, { sensitivity: "base" });
      if (title) return title;
      return String(a?.id ?? "").localeCompare(String(b?.id ?? ""));
    }
    return 0;
  };
  var generateAgendaWithResolver = ({
    resolve,
    startDate,
    endDate,
    referenceDate
  }) => {
    validateReportDateRange(startDate, endDate);
    let content = `Schedule for ${shortDate(startDate)} - ${shortDate(endDate, true)}

`;
    const includedDescriptions = /* @__PURE__ */ new Set();
    const tomorrow = referenceDate ? addDateKeyDays(referenceDate, 1) : void 0;
    let eventCount = 0;
    for (let dateKey = startDate; dateKey <= endDate; dateKey = addDateKeyDays(dateKey, 1)) {
      const { events, tagConfig } = resolve(dateKey);
      const weekday = weekdayForDateKey(dateKey);
      const dateEvents = events.filter((event) => includedOnDate(event, dateKey, tagConfig)).sort((a, b) => compareForDate(a, b, weekday, dateKey));
      if (!dateEvents.length) continue;
      let header = dayHeader(dateKey);
      if (dateKey === referenceDate) header = `Today: ${header}`;
      else if (dateKey === tomorrow) header = `Tomorrow: ${header}`;
      content += `${header}
`;
      for (const event of dateEvents) {
        const isAllDay = Boolean(effectiveValue2(event, "isAllDay", weekday, dateKey));
        const startTime = effectiveValue2(event, "startTime", weekday, dateKey);
        const endTime = effectiveValue2(event, "endTime", weekday, dateKey);
        const description = effectiveValue2(event, "description", weekday, dateKey);
        let time = "";
        if (!isAllDay && startTime) time = `${startTime}${endTime ? ` - ${endTime}` : ""}: `;
        content += `- ${time}${event.title}`;
        if (description) {
          const key = `${event.id}-${hashString(String(description))}`;
          if (!includedDescriptions.has(key)) {
            content += `
${formatIndentedDescription(String(description))}`;
            includedDescriptions.add(key);
          }
        }
        content += "\n";
        eventCount += 1;
      }
      content += "\n";
    }
    return { content, eventCount };
  };
  var generateAgenda = ({
    events,
    tagConfig,
    startDate,
    endDate,
    referenceDate
  }) => generateAgendaWithResolver({
    resolve: () => ({ events, tagConfig }),
    startDate,
    endDate,
    referenceDate
  });
  var generateAgendaFromLayers = ({
    layers,
    localTag,
    startDate,
    endDate,
    referenceDate
  }) => generateAgendaWithResolver({
    resolve: (date) => composeEventsForDate({ layers, localTag, date }),
    startDate,
    endDate,
    referenceDate
  });

  // lib/serenity-engine/schedule.ts
  var RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
  var UNIT_MS = {
    seconds: 1e3,
    minutes: 6e4,
    hours: 36e5,
    days: 864e5,
    weeks: 6048e5
  };
  var requireObject = (value, name) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${name} must be an object`);
    }
    return value;
  };
  var requireNonNegativeInteger = (value, name) => {
    if (!Number.isSafeInteger(value) || Number(value) < 0) {
      throw new Error(`${name} must be a non-negative safe integer`);
    }
    return Number(value);
  };
  var parseTimestamp = (value, name) => {
    if (typeof value !== "string" || !RFC3339.test(value)) {
      throw new Error(`${name} must be an RFC 3339 datetime with a timezone`);
    }
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) throw new Error(`${name} is invalid`);
    return timestamp;
  };
  var durationFor = (schedule) => schedule.duration_seconds === void 0 ? void 0 : requireNonNegativeInteger(schedule.duration_seconds, "duration_seconds") * 1e3;
  var resultFor = (runAtMs, durationMs, recurring, endAtMs) => ({
    runAtMs,
    ...endAtMs === void 0 && durationMs === void 0 ? {} : {
      endAtMs: endAtMs ?? runAtMs + Number(durationMs)
    },
    recurring
  });
  var nextScheduleOccurrence = (scheduleValue, nowMs, includeActiveWindow = false) => {
    const schedule = requireObject(scheduleValue, "schedule");
    if (schedule.version !== 1) throw new Error("schedule.version must be 1");
    if (!Number.isSafeInteger(nowMs)) throw new Error("nowMs must be a safe integer");
    const durationMs = durationFor(schedule);
    if (schedule.type === "one_time") {
      const start = requireObject(schedule.start, "start");
      let runAtMs;
      if (start.kind === "datetime") {
        runAtMs = parseTimestamp(start.datetime, "start.datetime");
      } else if (start.kind === "delay") {
        const delayMs = requireNonNegativeInteger(start.delay_seconds, "start.delay_seconds") * 1e3;
        const anchorMs = start.anchor_at === void 0 ? nowMs : parseTimestamp(start.anchor_at, "start.anchor_at");
        runAtMs = anchorMs + delayMs;
      } else {
        throw new Error("one_time start.kind must be datetime or delay");
      }
      const explicitEnd = schedule.end === void 0 ? void 0 : (() => {
        if (durationMs !== void 0) throw new Error("one_time schedule cannot use both end and duration_seconds");
        const end = requireObject(schedule.end, "end");
        if (end.kind !== "datetime") throw new Error("end.kind must be datetime");
        return parseTimestamp(end.datetime, "end.datetime");
      })();
      if (explicitEnd !== void 0 && explicitEnd <= runAtMs) {
        throw new Error("end.datetime must be after the scheduled start");
      }
      const endAtMs = explicitEnd ?? (durationMs === void 0 ? void 0 : runAtMs + durationMs);
      const active = endAtMs !== void 0 && runAtMs <= nowMs && nowMs < endAtMs;
      if (runAtMs < nowMs && !(includeActiveWindow && active)) {
        throw new Error("one_time schedule has no future occurrence");
      }
      return resultFor(runAtMs, durationMs, false, explicitEnd);
    }
    if (schedule.type === "recurring") {
      const untilMs = schedule.until === void 0 ? void 0 : parseTimestamp(schedule.until, "until");
      const frequency = requireObject(schedule.frequency, "frequency");
      const interval = requireNonNegativeInteger(frequency.interval, "frequency.interval");
      if (interval < 1) throw new Error("frequency.interval must be at least 1");
      const unit = frequency.unit;
      if (typeof unit !== "string" || !(unit in UNIT_MS)) {
        throw new Error("frequency.unit must be seconds, minutes, hours, days, or weeks");
      }
      const periodMs = interval * UNIT_MS[unit];
      if (!Number.isSafeInteger(periodMs)) throw new Error("frequency is too large");
      const startMs = schedule.start === void 0 ? nowMs : (() => {
        const start = requireObject(schedule.start, "start");
        if (start.kind !== "datetime") throw new Error("recurring start.kind must be datetime");
        return parseTimestamp(start.datetime, "start.datetime");
      })();
      const elapsed = nowMs - startMs;
      if (includeActiveWindow && durationMs !== void 0 && elapsed >= 0) {
        const previousSteps = Math.floor(elapsed / periodMs);
        const previousStart = startMs + previousSteps * periodMs;
        if (previousStart <= nowMs && nowMs < previousStart + durationMs) {
          if (untilMs !== void 0 && previousStart > untilMs) {
            throw new Error("recurring schedule has no occurrence before until");
          }
          return resultFor(previousStart, durationMs, true);
        }
      }
      const steps = elapsed <= 0 ? 0 : Math.ceil(elapsed / periodMs);
      const runAtMs = startMs + steps * periodMs;
      if (untilMs !== void 0 && runAtMs > untilMs) {
        throw new Error("recurring schedule has no occurrence before until");
      }
      return resultFor(runAtMs, durationMs, true);
    }
    throw new Error("schedule.type must be one_time or recurring");
  };

  // lib/serenity-engine/index.ts
  function dispatch(request) {
    switch (request.operation) {
      case "daily-reminders":
        return generateDailyReminders(request.input);
      case "agenda":
        return generateAgenda(request.input);
      case "compose":
        return composeConfiguration(request.input.layers);
      case "compose-events-for-date":
        return composeEventsForDate(request.input);
      case "agenda-from-layers":
        return generateAgendaFromLayers(request.input);
      case "daily-reminders-from-layers":
        return generateDailyRemindersFromLayers(request.input);
      case "normalize-event-operations":
        return normalizeEventOperations(request.input.document);
      case "schedule-next":
        return nextScheduleOccurrence(request.input.schedule, request.input.nowMs, request.input.includeActiveWindow);
      case "shinys-for-date":
        return shinysForDate(request.input);
      case "calculate-shinys-snapshot":
        return calculateShinysSnapshot(request.input.serverId, request.input.groups, request.input.servers);
      default:
        throw new Error(`Unsupported Serenity engine operation ${JSON.stringify(request.operation)}`);
    }
  }
  var invoke = (requestJson) => {
    try {
      const request = JSON.parse(requestJson);
      if (!request?.input) {
        throw new Error(`Unsupported Serenity engine operation ${JSON.stringify(request?.operation)}`);
      }
      const result = dispatch(request);
      return JSON.stringify({
        ok: true,
        engineVersion: ENGINE_VERSION,
        result
      });
    } catch (error) {
      return JSON.stringify({
        ok: false,
        engineVersion: ENGINE_VERSION,
        errorCode: error instanceof SerenityEngineError ? error.code : "INVALID_REQUEST",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  };
  return __toCommonJS(index_exports);
})();
