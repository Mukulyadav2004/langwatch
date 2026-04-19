import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute } from "hono-openapi";
import { resolver, validator as zValidator } from "hono-openapi/zod";
import { z } from "zod";
import { getAllForProjectInput } from "~/server/api/routers/traces.schemas";
import { getProtectionsForProject } from "~/server/api/utils";
import { prisma } from "~/server/db";
import { formatSpansDigest } from "~/server/tracer/spanToReadableSpan";
import type { Span, Trace } from "~/server/tracer/types";
import { enrichTracesWithEvaluations } from "~/server/traces/enrich-evaluations";
import { TraceService } from "~/server/traces/trace.service";
import {
  formatTraceSummaryDigest,
  generateAsciiTree,
} from "~/server/traces/trace-formatting";
import { createLogger } from "~/utils/logger/server";
import { ImprovementHypothesesService } from "../../../../server/improvement-hypotheses/improvement-hypotheses.service";
import type { AuthMiddlewareVariables } from "../../middleware";
import { baseResponses } from "../../shared/base-responses";
import { coerceToEpoch, flexibleDateSchema } from "../../shared/schemas";

const logger = createLogger("langwatch:api:traces");

// Define types for our Hono context variables
type Variables = AuthMiddlewareVariables;

// Define the Hono app
export const app = new Hono<{
  Variables: Variables;
}>().basePath("/");

// Body schema for the search endpoint: reuses getAllForProjectInput but adjusts
// startDate/endDate to accept ISO strings alongside epoch numbers, and adds
// scrollId and format fields. llmMode is kept for backward compatibility.
const traceSearchBodySchema = getAllForProjectInput
  .omit({
    projectId: true,
    startDate: true,
    endDate: true,
  })
  .extend({
    startDate: flexibleDateSchema,
    endDate: flexibleDateSchema,
    scrollId: z.string().optional().nullable(),
    format: z
      .enum(["digest", "json"])
      .optional()
      .describe(
        "Output format: 'digest' (AI-readable trace digest) or 'json' (full raw data)",
      ),
    includeSpans: z
      .boolean()
      .optional()
      .describe(
        "When true, fetches full span data for each trace. Useful for bulk export. Default false.",
      ),
    llmMode: z.boolean().optional(),
  });

const hypothesesRequestSchema = z
  .object({
    traceIds: z.array(z.string()).min(1).max(100).optional(),
    startDate: flexibleDateSchema.optional(),
    endDate: flexibleDateSchema.optional(),
    pageSize: z.number().min(1).max(100).optional(),
    maxHypothesesPerCluster: z.number().min(1).max(5).optional(),
    minClusterSize: z.number().min(1).max(20).optional(),
    evaluationScoreThreshold: z.number().min(0).max(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.traceIds?.length) {
      return;
    }

    if (!value.startDate || !value.endDate) {
      ctx.addIssue({
        code: "custom",
        message:
          "Provide either traceIds or both startDate and endDate to generate hypotheses.",
      });
    }
  });

app.post(
  "/hypotheses",
  describeRoute({
    description:
      "Generate MVP improvement hypotheses for a project from traces, evaluations, and feedback signals.",
    responses: {
      ...baseResponses,
      200: {
        description:
          "Clustered failure modes with ranked improvement hypotheses",
        content: {
          "application/json": {
            schema: resolver(z.object({}).passthrough()),
          },
        },
      },
    },
  }),
  zValidator("json", hypothesesRequestSchema),
  async (c) => {
    const project = c.get("project");
    const body = c.req.valid("json");
    const protections = await getProtectionsForProject(prisma, {
      projectId: project.id,
    });
    const traceService = TraceService.create(prisma);

    let traces: Trace[];
    let evaluationsByTraceId: Record<string, Trace["evaluations"]>;

    if (body.traceIds?.length) {
      traces = await traceService.getTracesWithSpans(
        project.id,
        body.traceIds,
        protections,
      );
      evaluationsByTraceId = await traceService.getEvaluationsMultiple(
        project.id,
        body.traceIds,
        protections,
      );
    } else {
      const searchResult = await traceService.getAllTracesForProject(
        {
          projectId: project.id,
          startDate: coerceToEpoch(body.startDate),
          endDate: coerceToEpoch(body.endDate),
          pageSize: body.pageSize ?? 50,
        },
        protections,
        {
          includeSpans: true,
        },
      );
      traces = searchResult.groups.flat() as Trace[];
      evaluationsByTraceId = searchResult.traceChecks;
    }

    const hydratedTraces = traces.map((trace) => ({
      ...trace,
      evaluations: evaluationsByTraceId[trace.trace_id] ?? [],
    }));

    const hypothesesService = new ImprovementHypothesesService();
    const result = hypothesesService.generate(hydratedTraces, {
      maxHypothesesPerCluster: body.maxHypothesesPerCluster,
      minClusterSize: body.minClusterSize,
      evaluationScoreThreshold: body.evaluationScoreThreshold,
    });

    return c.json(result);
  },
);

// POST /search - Search traces for a project
app.post(
  "/search",
  describeRoute({
    description: "Search traces for a project",
    responses: {
      ...baseResponses,
      200: {
        description: "Matching traces with pagination",
        content: {
          "application/json": {
            schema: resolver(
              z.object({
                traces: z.array(z.any()),
                pagination: z.object({
                  totalHits: z.number(),
                  scrollId: z.string().optional(),
                }),
              }),
            ),
          },
        },
      },
    },
  }),
  zValidator("json", traceSearchBodySchema),
  async (c) => {
    const project = c.get("project");
    const params = c.req.valid("json");
    const {
      format: formatParam,
      includeSpans,
      llmMode,
      scrollId,
      ...searchFields
    } = params;
    const format = formatParam ?? (llmMode ? "digest" : "json");

    logger.info({ projectId: project.id }, "Searching traces for project");

    const pageSize = Math.min(searchFields.pageSize ?? 1000, 1000);
    const protections = await getProtectionsForProject(prisma, {
      projectId: project.id,
    });
    const traceService = TraceService.create(prisma);
    const results = await traceService.getAllTracesForProject(
      {
        ...searchFields,
        projectId: project.id,
        startDate: coerceToEpoch(params.startDate),
        endDate: coerceToEpoch(params.endDate),
        pageSize,
      },
      protections,
      {
        downloadMode: true,
        includeSpans: includeSpans ?? false,
        scrollId: scrollId ?? undefined,
      },
    );

    const rawTraces = results.groups.flat() as Trace[];
    const enrichedTraces = enrichTracesWithEvaluations({
      traces: rawTraces,
      traceChecks: results.traceChecks,
    });

    let traces: unknown[];
    if (format === "digest") {
      traces = enrichedTraces.map((trace) => ({
        trace_id: trace.trace_id,
        formatted_trace: formatTraceSummaryDigest(trace),
        input: trace.input,
        output: trace.output,
        timestamps: trace.timestamps,
        metadata: trace.metadata,
        error: trace.error,
        evaluations: trace.evaluations,
      }));
    } else {
      traces = enrichedTraces;
    }

    return c.json({
      traces,
      pagination: {
        totalHits: results.totalHits,
        scrollId: results.scrollId,
      },
    });
  },
);

// GET /:traceId - Get a single trace by ID
app.get(
  "/:traceId",
  describeRoute({
    description:
      "Get a single trace by ID. Defaults to AI-readable digest format.",
    parameters: [
      {
        name: "traceId",
        in: "path",
        description: "The trace ID",
        required: true,
        schema: { type: "string" },
      },
      {
        name: "format",
        in: "query",
        description:
          "Output format: 'digest' (default, AI-readable) or 'json' (full raw data)",
        required: false,
        schema: { type: "string", enum: ["digest", "json"] },
      },
      {
        name: "llmMode",
        in: "query",
        description: "Deprecated: use format=digest instead",
        required: false,
        schema: { type: "string", enum: ["true", "false", "1", "0"] },
      },
    ],
    responses: {
      ...baseResponses,
      200: {
        description: "Trace detail with spans, evaluations, and ASCII tree",
        content: {
          "application/json": {
            schema: resolver(z.object({}).passthrough()),
          },
        },
      },
      404: {
        description: "Trace not found",
        content: {
          "application/json": {
            schema: resolver(z.object({ message: z.string() })),
          },
        },
      },
    },
  }),
  async (c) => {
    const project = c.get("project");
    const { traceId } = c.req.param();
    const formatParam = c.req.query("format");
    const llmModeParam = c.req.query("llmMode");
    const format =
      formatParam ??
      (llmModeParam === "true" || llmModeParam === "1" ? "digest" : "json");

    logger.info({ projectId: project.id, traceId }, "Getting trace by ID");

    const protections = await getProtectionsForProject(prisma, {
      projectId: project.id,
    });
    const traceService = TraceService.create(prisma);
    const trace = await traceService.getById(project.id, traceId, protections);

    if (!trace) {
      throw new HTTPException(404, {
        message: "Trace not found.",
      });
    }

    const evaluationsMap = await traceService.getEvaluationsMultiple(
      project.id,
      [traceId],
      protections,
    );
    const evaluations = evaluationsMap[traceId] ?? [];

    if (format === "digest") {
      return c.json({
        trace_id: traceId,
        formatted_trace: await formatSpansDigest(trace.spans ?? []),
        timestamps: trace.timestamps,
        metadata: trace.metadata,
        evaluations,
      });
    }

    const asciiTree = generateAsciiTree(trace.spans);
    return c.json({
      ...trace,
      evaluations,
      ascii_tree: asciiTree,
    });
  },
);
