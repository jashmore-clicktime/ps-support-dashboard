import "./loadEnv.js";

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { config, parseLookbackDays, useMockData } from "./config.js";
import {
  getInstances as getMockInstances,
  getSystems as getMockSystems,
  refreshInstance as mockRefreshInstance,
} from "./mock/instances.js";
import { getInstanceDetail as getMockInstanceDetail } from "./mock/detail.js";
import {
  getInstanceDetail as getLiveInstanceDetail,
  listInstanceRows,
  listInstanceRowsAsync,
  listSystems,
  listSystemsAsync,
  refreshInstanceRow,
  runFullSweep,
} from "./services/instanceService.js";
import { runInstanceFlowAction } from "./services/flowActions.js";
import { startRollingRefreshWorker } from "./services/rollingRefreshWorker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mock = useMockData();

const app = express();
app.use(express.json());

const api = express.Router();

api.get("/health", (_req, res) => {
  res.json({
    ok: true,
    mode: mock ? "mock" : "prismatic",
    overviewLookbackDays: config.overviewLookbackDays,
    detailLookbackMaxDays: config.detailLookbackMaxDays,
    detailLookbackDefaultDays: config.detailLookbackDefaultDays,
  });
});

api.get("/instances", async (req, res) => {
  const system = typeof req.query.system === "string" ? req.query.system : undefined;
  const customer =
    typeof req.query.customer === "string" ? req.query.customer : undefined;

  if (mock) {
    res.json({
      instances: getMockInstances({ system, customer }),
      refreshedAt: new Date().toISOString(),
    });
    return;
  }

  try {
    res.json(await listInstanceRowsAsync({ system, customer }));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to list instances",
    });
  }
});

api.get("/systems", async (_req, res) => {
  if (mock) {
    res.json({ systems: getMockSystems() });
    return;
  }
  try {
    res.json({ systems: await listSystemsAsync() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to list systems",
    });
  }
});

api.get("/instances/:id", async (req, res) => {
  if (mock) {
    const detail = getMockInstanceDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: "instance not found" });
      return;
    }
    res.json({ instance: detail });
    return;
  }

  try {
    const lookbackDays = parseLookbackDays(req.query.lookbackDays);
    const refresh = req.query.refresh !== "false";
    const detail = await getLiveInstanceDetail(req.params.id, { lookbackDays, refresh });
    if (!detail) {
      res.status(404).json({ error: "instance not found" });
      return;
    }
    res.json({ instance: detail });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load instance",
    });
  }
});

api.post("/sweep", async (_req, res) => {
  if (mock) {
    res.json({ ok: true, mode: "mock" });
    return;
  }
  try {
    await runFullSweep();
    res.json(await listInstanceRowsAsync({}));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Sweep failed",
    });
  }
});

api.post("/instances/:id/flows/:flowKey/run", async (req, res) => {
  const params = (req.body?.params ?? {}) as Record<string, string>;
  if (mock) {
    const detail = getMockInstanceDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: "instance not found" });
      return;
    }
    const flow =
      detail.flows.find((f) => f.key === req.params.flowKey) ??
      detail.additionalActions?.find((a) => a.flowKey === req.params.flowKey || a.id === req.params.flowKey);
    if (flow?.actionKind === "view") {
      const renderer = flow.responseView?.renderer ?? "json";
      res.json({
        ok: true,
        message: `${flow.label} loaded (mock)`,
        view: {
          renderer,
          title: flow.label,
          data:
            renderer === "table"
              ? [
                  {
                    CTAccountNumber: "12345",
                    EntityType: "USER",
                    EntityID: "ct-user-1",
                    ExternalID: "226",
                    CTID: "4oUDq0xCUMHPR7zR7wmQBRg2",
                    Label: "Joan Ashmore",
                    Label2: "jashmore@clicktime.com",
                    Label3: "1",
                    LastResult: "OK-USER-MAP",
                  },
                ]
              : renderer === "object"
                ? {
                    id: "226",
                    firstName: "Joan",
                    lastName: "Ashmore",
                    displayName: "Joan Ashmore",
                    status: "Active",
                    workEmail: "jashmore@clicktime.com",
                    hireDate: "2024-03-11",
                    employmentHistoryStatus: "Full Time",
                  }
                : {
                    ok: true,
                    data: {
                      workEmail: "user@example.com",
                      externalId: "123",
                      note: "Mock view response — connect Prismatic for live data",
                    },
                  },
        },
        flows: detail.flows,
        additionalActions: detail.additionalActions ?? [],
        lastRefreshedAt: detail.lastRefreshedAt ?? null,
      });
      return;
    }
    res.json({
      ok: true,
      message: `${req.params.flowKey} — triggered (mock)`,
      flows: detail.flows,
      additionalActions: detail.additionalActions ?? [],
      lastRefreshedAt: new Date().toISOString(),
    });
    return;
  }
  try {
    const result = await runInstanceFlowAction(req.params.id, {
      flowKey: req.params.flowKey,
      params,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Flow run failed";
    res.status(400).json({ error: msg });
  }
});

api.post("/instances/:id/actions/:actionId/run", async (req, res) => {
  const params = (req.body?.params ?? {}) as Record<string, string>;
  if (mock) {
    const detail = getMockInstanceDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: "instance not found" });
      return;
    }
    res.json({
      ok: true,
      message: `${req.params.actionId} — triggered (mock)`,
      flows: detail.flows,
      additionalActions: detail.additionalActions ?? [],
      lastRefreshedAt: new Date().toISOString(),
    });
    return;
  }
  try {
    const result = await runInstanceFlowAction(req.params.id, {
      actionId: req.params.actionId,
      params,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Action run failed";
    res.status(400).json({ error: msg });
  }
});

api.post("/instances/:id/refresh", async (req, res) => {
  if (mock) {
    const row = mockRefreshInstance(req.params.id);
    if (!row) {
      res.status(404).json({ error: "instance not found" });
      return;
    }
    res.json({ instance: row });
    return;
  }

  try {
    const lookbackDays = parseLookbackDays(
      req.body?.lookbackDays ?? req.query.lookbackDays
    );
    const row = await refreshInstanceRow(req.params.id, lookbackDays);
    res.json({ instance: row });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Refresh failed";
    res.status(msg.includes("not found") ? 404 : 500).json({ error: msg });
  }
});

app.use("/api", api);

const frontendDist = path.resolve(__dirname, "../../frontend/dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

startRollingRefreshWorker();

app.listen(config.port, () => {
  console.log(
    `[support-dashboard] listening on http://localhost:${config.port} (${mock ? "mock" : "prismatic"})`
  );
});
