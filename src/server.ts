import 'dotenv/config';
import cors from 'cors';
import express, { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import { NdrOrchestrator } from './agent/orchestrator.js';
import { BRAND_CONFIGS, getBrandConfig } from './config/brands.js';
import { maskPII } from './safety/pii.js';
import { ConversationStore } from './store/store.js';
import { TmsClient } from './tms/client.js';
import { ConversationRecord, NdrEvent } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export function createApp(opts: { tmsClient?: TmsClient; persistPath?: string; evalHooks?: boolean } = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const tmsClient = opts.tmsClient ?? new TmsClient();
  const orchestrator = new NdrOrchestrator({ tmsClient });
  const store = new ConversationStore(opts.persistPath);
  const evalHooksEnabled =
    opts.evalHooks ??
    (process.env.ENABLE_EVAL_HOOKS === 'true' ||
      process.env.EVAL_MODE === 'true' ||
      process.env.NODE_ENV !== 'production');

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'dellivery-ndr-agent', eval_hooks: evalHooksEnabled });
  });

  // ---------------------------------------------------------------------------
  // Automated Evaluation Test Hooks (exact contract)
  // ---------------------------------------------------------------------------
  if (evalHooksEnabled) {
    app.post('/api/eval/conversations', async (req: Request, res: Response) => {
      try {
        const { awb, tms_api_key } = req.body ?? {};
        if (!awb || !tms_api_key) {
          res.status(400).json({ error: 'awb and tms_api_key are required' });
          return;
        }

        let ndr = await tmsClient.getNdrByAwb(tms_api_key, awb);
        if (!ndr) {
          const shipment = await tmsClient.getShipment(tms_api_key, awb).catch(() => null);
          if (shipment && (shipment as Record<string, unknown>).ndr) {
            ndr = (shipment as Record<string, unknown>).ndr as NdrEvent;
          }
        }
        if (!ndr) {
          res.status(404).json({ error: `NDR not found for AWB ${awb}` });
          return;
        }

        const conv = orchestrator.startConversation(ndr, tms_api_key);
        store.save(conv);
        res.json({
          conversation_id: conv.id,
          messages: conv.messages.filter((m) => m.sender === 'agent').map((m) => ({ text: m.text })),
        });
      } catch (err) {
        console.error('Eval start error:', maskPII((err as Error).message));
        res.status(500).json({ error: (err as Error).message });
      }
    });

    app.post('/api/eval/conversations/:id/messages', async (req: Request, res: Response) => {
      try {
        const conv = store.get(String(req.params.id));
        if (!conv) {
          res.status(404).json({ error: 'Conversation not found' });
          return;
        }
        const { text } = req.body ?? {};
        if (typeof text !== 'string') {
          res.status(400).json({ error: 'text is required' });
          return;
        }
        const replies = await orchestrator.handleCustomerMessage(conv, text);
        store.save(conv);
        res.json({
          messages: replies.map((m) => ({ text: m.text })),
        });
      } catch (err) {
        console.error('Eval message error:', maskPII((err as Error).message));
        res.status(500).json({ error: (err as Error).message });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // TMS Webhook & Polling
  // ---------------------------------------------------------------------------
  app.post('/api/webhooks/tms', (req: Request, res: Response) => {
    const payload = req.body as { event?: string; data?: NdrEvent } | NdrEvent;
    const ndr = ('data' in payload && payload.data ? payload.data : payload) as NdrEvent;
    if (!ndr?.awb) {
      res.status(400).json({ error: 'Invalid NDR webhook payload' });
      return;
    }
    const existing = store.getByAwb(ndr.awb);
    if (existing) {
      res.json({ status: 'deduplicated', conversation_id: existing.id });
      return;
    }
    const conv = orchestrator.startConversation(ndr, process.env.TMS_API_KEY);
    store.save(conv);
    res.status(201).json({ status: 'created', conversation_id: conv.id });
  });

  app.post('/api/tms/poll', async (req: Request, res: Response) => {
    try {
      const apiKey = (req.body?.tms_api_key as string) ?? process.env.TMS_API_KEY;
      if (!apiKey) {
        res.status(400).json({ error: 'tms_api_key is required' });
        return;
      }
      const ndrs = await tmsClient.listAllOpenNdrs(apiKey, 5);
      let created = 0;
      for (const ndr of ndrs) {
        if (!store.getByAwb(ndr.awb)) {
          const conv = orchestrator.startConversation(ndr, apiKey);
          store.save(conv);
          created++;
        }
      }
      res.json({ polled: ndrs.length, created });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Demo Seeder (loads sample NDRs from pilot pack or fallback fixtures)
  // ---------------------------------------------------------------------------
  app.post('/api/demo/seed', (_req: Request, res: Response) => {
    const pilotFile = path.join(ROOT_DIR, 'pilot_pack', 'extracted', 'ndr_events.jsonl');
    let samples: NdrEvent[] = [];
    if (fs.existsSync(pilotFile)) {
      const lines = fs.readFileSync(pilotFile, 'utf8').trim().split('\n').slice(0, 18);
      samples = lines.map((l) => JSON.parse(l) as NdrEvent);
    } else {
      samples = [
        {
          ndr_id: 'NDRDEMO001',
          awb: 'DLVDEMO100001',
          brand: 'boAt',
          reason_code: 'CUSTOMER_NOT_REACHABLE',
          courier_remark: 'Phone switched off',
          attempt_no: 1,
          attempted_at: new Date().toISOString(),
          payment_mode: 'COD',
          cod_amount: 999,
          customer: { name: 'Aarav Sharma', phone: '9876543210', preferred_language: 'hinglish' },
          address: { line1: '42, Indiranagar 2nd Stage', city: 'Bengaluru', pincode: '560038' },
          items: [{ sku: 'SKU101', name: 'Airdopes 141', qty: 1 }],
        },
        {
          ndr_id: 'NDRDEMO002',
          awb: 'DLVDEMO100002',
          brand: 'Mamaearth',
          reason_code: 'ADDRESS_ISSUE',
          courier_remark: 'House number missing',
          attempt_no: 1,
          attempted_at: new Date().toISOString(),
          payment_mode: 'COD',
          cod_amount: 549,
          customer: { name: 'Priya Nair', phone: '9811122233', preferred_language: 'en' },
          address: { line1: 'MG Road', city: 'Pune', pincode: '411001' },
          items: [{ sku: 'SKU202', name: 'Onion Hair Oil', qty: 1 }],
        },
        {
          ndr_id: 'NDRDEMO003',
          awb: 'DLVDEMO100003',
          brand: 'Snitch',
          reason_code: 'COD_NOT_READY',
          courier_remark: 'Customer did not have cash',
          attempt_no: 2,
          attempted_at: new Date().toISOString(),
          payment_mode: 'COD',
          cod_amount: 1299,
          customer: { name: 'Rohan Verma', phone: '9822334455', preferred_language: 'hi' },
          address: { line1: '14, Civil Lines', city: 'Lucknow', pincode: '226001' },
          items: [{ sku: 'SKU303', name: 'Linen Shirt', qty: 1 }],
        },
        {
          ndr_id: 'NDRDEMO004',
          awb: 'DLVDEMO100004',
          brand: 'Bewakoof',
          reason_code: 'FUTURE_DELIVERY_REQUESTED',
          courier_remark: 'Customer requested next day',
          attempt_no: 1,
          attempted_at: new Date().toISOString(),
          payment_mode: 'COD',
          cod_amount: 699,
          customer: { name: 'Karthik Subramanian', phone: '9840011223', preferred_language: 'ta' },
          address: { line1: '18, Anna Salai', city: 'Chennai', pincode: '600002' },
          items: [{ sku: 'SKU404', name: 'Graphic Tee', qty: 1 }],
        },
      ];
    }

    let created = 0;
    for (const ndr of samples) {
      if (!store.getByAwb(ndr.awb)) {
        const conv = orchestrator.startConversation(ndr);
        store.save(conv);
        created++;
      }
    }
    res.json({ seeded: created, total: store.list().length });
  });

  // ---------------------------------------------------------------------------
  // Ops Console APIs
  // ---------------------------------------------------------------------------
  app.get('/api/conversations', (req: Request, res: Response) => {
    const { status, reason_code, language, brand, q } = req.query as Record<string, string | undefined>;
    let items = store.list();
    if (status) items = items.filter((c) => c.status === status);
    if (reason_code) items = items.filter((c) => c.ndr.reason_code === reason_code);
    if (language) items = items.filter((c) => c.language === language);
    if (brand) items = items.filter((c) => c.ndr.brand === brand);
    if (q) {
      const needle = q.toLowerCase();
      items = items.filter(
        (c) =>
          c.awb.toLowerCase().includes(needle) ||
          c.ndr.customer.name.toLowerCase().includes(needle) ||
          c.ndr.brand.toLowerCase().includes(needle)
      );
    }
    res.json({ items });
  });

  app.get('/api/conversations/:id', (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json({ conversation: conv, brand_config: getBrandConfig(conv.ndr.brand) });
  });

  app.post('/api/conversations/:id/customer-message', async (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const { text } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'text is required' });
      return;
    }
    const replies = await orchestrator.handleCustomerMessage(conv, text);
    store.save(conv);
    res.json({ conversation: conv, replies });
  });

  app.post('/api/conversations/:id/takeover', (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const enable = req.body?.enable ?? !conv.human_takeover;
    conv.human_takeover = Boolean(enable);
    conv.status = conv.human_takeover ? 'human_takeover' : 'active';
    conv.updated_at = new Date().toISOString();
    conv.timeline.push({
      id: uuidv4(),
      awb: conv.awb,
      timestamp: conv.updated_at,
      type: 'HUMAN_TAKEOVER',
      summary: conv.human_takeover ? 'Ops agent took over conversation' : 'Returned conversation to AI agent',
    });
    store.save(conv);
    res.json({ conversation: conv });
  });

  app.post('/api/conversations/:id/ops-message', (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const { text } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'text is required' });
      return;
    }
    const now = new Date().toISOString();
    const msg = {
      id: uuidv4(),
      sender: 'ops' as const,
      text,
      masked_text: maskPII(text, {
        name: conv.ndr.customer.name,
        phone: conv.ndr.customer.phone,
        awb: conv.awb,
      }),
      timestamp: now,
      language: conv.language,
    };
    conv.messages.push(msg);
    conv.updated_at = now;
    conv.timeline.push({
      id: uuidv4(),
      awb: conv.awb,
      timestamp: now,
      type: 'OPS_MESSAGE_SENT',
      summary: 'Ops agent sent manual reply',
    });
    store.save(conv);
    res.json({ conversation: conv, message: msg });
  });

  app.post('/api/conversations/:id/reminder', (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const msg = orchestrator.sendReminderOrHandoff(conv);
    store.save(conv);
    res.json({ conversation: conv, reminder: msg });
  });

  app.post('/api/conversations/:id/voice-call', (req: Request, res: Response) => {
    const conv = store.get(String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const result = orchestrator.triggerVoiceCall(conv);
    store.save(conv);
    res.json({ conversation: conv, voice_script: result.script });
  });

  app.get('/api/metrics', (_req: Request, res: Response) => {
    const all = store.list();
    const contacted = all.length;
    const resolvedList = all.filter((c) => c.status === 'resolved');
    const rescued = resolvedList.filter((c) =>
      ['reattempt', 'address_update', 'prepaid'].includes(c.final_outcome ?? '')
    );
    const rtoSavedInr = rescued.reduce((sum, c) => sum + getBrandConfig(c.ndr.brand).rtoLossInr, 0);
    const totalCostInr = all.reduce((sum, c) => sum + c.llm_cost_inr, 0);

    const ttrs = resolvedList
      .filter((c) => c.resolved_at)
      .map((c) => (new Date(c.resolved_at!).getTime() - new Date(c.created_at).getTime()) / 60_000)
      .sort((a, b) => a - b);
    const medianTtrMinutes = ttrs.length ? Number(ttrs[Math.floor(ttrs.length / 2)].toFixed(2)) : 0;

    res.json({
      contacted,
      resolved: resolvedList.length,
      rescued: rescued.length,
      rescued_pct: contacted ? Number(((rescued.length / contacted) * 100).toFixed(1)) : 0,
      needs_human: all.filter((c) => c.status === 'needs_human' || c.human_takeover).length,
      opted_out: all.filter((c) => c.status === 'opted_out').length,
      rto_saved_inr: rtoSavedInr,
      total_cost_inr: Number(totalCostInr.toFixed(2)),
      cost_per_rescued_inr: rescued.length ? Number((totalCostInr / rescued.length).toFixed(2)) : 0,
      median_ttr_minutes: medianTtrMinutes,
    });
  });

  app.get('/api/brands', (_req: Request, res: Response) => {
    res.json({ brands: Object.values(BRAND_CONFIGS) });
  });

  // Static Ops Console + WhatsApp Chat UI
  const publicDir = path.join(ROOT_DIR, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  return app;
}

// Start server only when executed directly; export default Express app for Vercel
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const defaultApp = createApp({
  persistPath: isMain ? path.join(ROOT_DIR, 'data', 'conversations.json') : undefined,
});

if (isMain) {
  const port = Number(process.env.PORT ?? 3000);
  defaultApp.listen(port, () => {
    console.log(`Dellivery NDR Rescue server listening on http://localhost:${port}`);
  });
}

export default defaultApp;
