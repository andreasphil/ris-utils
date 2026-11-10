// @ts-check
import { exec as execCb } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { promisify, styleText } from "node:util";
import * as p from "@clack/prompts";

/**
 * @typedef {object} WorkItem
 * @property {string} key
 * @property {object} fields
 * @property {string} fields.summary
 * @property {object} fields.assignee
 * @property {string} fields.assignee.displayName
 * @property {object} fields.issuetype
 * @property {string} fields.issuetype.name
 * @property {object} fields.priority
 * @property {string} fields.priority.name
 * @property {object} fields.status
 * @property {string} fields.status.name
 */

const exec = promisify(execCb);

/**
 * Exits if the user cancelled the prompt, otherwise returns the value.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
function unlessCancelled(value) {
  if (p.isCancel(value)) {
    p.cancel("cancelled");
    exit(1);
  }

  return value;
}

/**
 * @param {object} options
 * @param {boolean} [options.includeWatched=false]
 * @returns {Promise<WorkItem[]>}
 */
async function getWorkItems({ includeWatched = false }) {
  let raw;

  if (existsSync("./workItems.json")) {
    // dev mode: read tasks from file if it exists
    raw = await readFile("./workItems.json", "utf-8");
  } else {
    const query = `${
      includeWatched
        ? "(assignee = currentUser() OR watcher = currentUser())"
        : "assignee = currentUser()"
    } AND statusCategory != Done`;

    const { stdout } = await exec(
      ["acli", "jira workitem search", "--json", `--jql="${query}"`].join(" "),
    );
    raw = stdout;
  }

  return JSON.parse(raw);
}

/**
 * @param {WorkItem} item
 * @returns {string}
 */
function formatPriority(item) {
  switch (item.fields.priority.name) {
    case "Highest":
      return styleText("red", ">>");
    case "High":
      return styleText("red", "> ");
    case "Low":
      return styleText("blue", "< ");
    case "Lowest":
      return styleText("blue", "<<");
    default:
      return styleText("yellow", "- ");
  }
}

/**
 * @param {WorkItem} item
 * @returns {string}
 */
function formatWorkItem(item) {
  return `${formatPriority(item)} ${item.key}: ${item.fields.summary}`;
}

/**
 * @param {WorkItem[]} workItems
 * @returns {Promise<WorkItem>}
 */
async function chooseFromWorkItems(workItems) {
  const key = unlessCancelled(
    await p.autocomplete({
      message: "Pick a work item",
      placeholder: "Type to search…",
      maxItems: 15,
      options: workItems.map((item) => ({
        value: item.key,
        label: formatWorkItem(item),
        hint: item.fields.status.name.toLowerCase(),
      })),
      filter: (search, option) => {
        const item = workItems.find((i) => i.key === option.value);
        if (!item) return false;
        const haystack = [item.key, item.fields.summary, item.fields.status.name]
          .join(" ")
          .toLowerCase();
        return haystack.includes(search.toLowerCase());
      },
    }),
  );

  const workItem = workItems.find((i) => i.key === key);
  if (!workItem) throw new Error(`unknown work item ${key}`);
  return workItem;
}

/**
 * @param {WorkItem} workItem
 * @returns {string}
 */
function formatBranchName(workItem) {
  const key = workItem.key.toLowerCase();

  const title = workItem.fields.summary.replace(/\W+/g, "-").replace(/-$/, "").toLowerCase();

  return `${key}-${title}`;
}

/** @param {string} name */
async function branchExists(name) {
  try {
    await exec(`git branch | grep -E "(^|\\s)${name}($|\\s)"`);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} name */
async function createOrSwitchBranch(name) {
  if (await branchExists(name)) {
    await exec(`git switch ${name}`);
    p.outro(`Switched to ${styleText("cyan", name)}`);
    return;
  }

  const shouldCreate = unlessCancelled(
    await p.confirm({
      message: `Create branch ${styleText("cyan", name)}?`,
      initialValue: true,
    }),
  );

  if (!shouldCreate) {
    p.cancel("no branch created");
    exit(1);
  }

  await exec(`git switch -c ${name}`);
  p.outro(`Created and switched to ${styleText("cyan", name)}`);
}

const args = argv.slice(2);

p.intro("switch branch from jira");

const status = p.spinner();
status.start("Loading work items");

/** @type {WorkItem[]} */
let workItems;

try {
  workItems = await getWorkItems({
    includeWatched: args.includes("--watched"),
  });
  status.stop(`Loaded ${workItems.length} work items`);
} catch (e) {
  status.error("Failed to load work items");
  p.log.error(e instanceof Error ? e.message : String(e));
  exit(1);
}

if (workItems.length === 0) {
  p.outro("Nothing to do: no open work items");
  exit(0);
}

const workItem = await chooseFromWorkItems(workItems);

try {
  await createOrSwitchBranch(formatBranchName(workItem));
} catch (e) {
  p.cancel(e instanceof Error ? e.message : String(e));
  exit(1);
}
