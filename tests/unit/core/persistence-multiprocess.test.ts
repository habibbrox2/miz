import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SqlPersistence, type TaskImport } from "../../../src/core/persistence.js";

const directories: string[] = [];
const stores: SqlPersistence[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("SqlPersistence cross-process file coordination", () => {
  it("shares the latest database snapshot between independent sql.js instances", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-shared-db-"));
    directories.push(directory);
    const dbPath = path.join(directory, "shared.db");
    const first = new SqlPersistence({ dbPath });
    const second = new SqlPersistence({ dbPath });
    stores.push(first, second);
    await Promise.all([first.init(), second.init()]);

    const now = new Date();
    first.createProject({
      id: "project-1",
      rootPath: "C:/work/project-1",
      name: "Project 1",
      createdAt: now,
      updatedAt: now,
    });

    expect(second.getProject("project-1")?.name).toBe("Project 1");

    const task: TaskImport = {
      id: "task-1",
      projectId: "project-1",
      title: "Persistent task",
      description: "Visible to every MCP process",
      classification: "small",
      status: "CREATED",
      priority: "normal",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      plannerInvocations: 0,
    };
    first.createTask(task);

    expect(second.getTask("task-1")?.title).toBe("Persistent task");
    second.updateTask({ id: "task-1", status: "IMPLEMENTING" });
    expect(first.getTask("task-1")?.status).toBe("IMPLEMENTING");
  });

  it("serializes concurrent writes from independent instances without losing rows", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-shared-db-"));
    directories.push(directory);
    const dbPath = path.join(directory, "shared.db");
    const first = new SqlPersistence({ dbPath });
    const second = new SqlPersistence({ dbPath });
    stores.push(first, second);
    await Promise.all([first.init(), second.init()]);

    const now = new Date();
    first.createProject({
      id: "project-1",
      rootPath: "C:/work/project-1",
      name: "Project 1",
      createdAt: now,
      updatedAt: now,
    });

    const create = (id: string): TaskImport => ({
      id,
      projectId: "project-1",
      title: id,
      description: id,
      classification: "small",
      status: "CREATED",
      priority: "normal",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      plannerInvocations: 0,
    });

    await Promise.all([
      Promise.resolve().then(() => first.createTask(create("task-a"))),
      Promise.resolve().then(() => second.createTask(create("task-b"))),
    ]);

    expect(first.listTasks({ projectId: "project-1" }).map((task) => task.id).sort()).toEqual([
      "task-a",
      "task-b",
    ]);
  });
});
