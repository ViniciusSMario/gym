import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Catraca Control iD de mentira, com as rotas e os formatos da documentação oficial
 * (controlid.com.br/docs/access-api-pt): login com sessão, objetos, configuração, modo Pro, remote_enroll e monitor.
 */
export class ControlIdSimulator {
  private server!: Server;
  private session = '';
  port = 0;
  password = 'segredo-da-catraca';
  readonly devices: { id: number; name: string; ip: string }[] = [];
  readonly users = new Map<number, string>();
  readonly config: Record<string, Record<string, string>> = {};
  readonly opened: string[] = [];
  enrollError: string | null = null;
  cardToEnroll = 987654321;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://x');
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, never>;
        const [status, data] = this.route(url, body);
        res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data));
      });
    });
    await new Promise<void>((d) => this.server.listen(0, '127.0.0.1', d));
    this.port = (this.server.address() as AddressInfo).port;
  }
  async stop(): Promise<void> { this.server.closeAllConnections(); await new Promise((d) => this.server.close(d)); }

  private route(url: URL, b: Record<string, any>): [number, unknown] {
    const command = url.pathname.slice(1).replace('.fcgi', '');
    if (command === 'login') {
      if (b.login !== 'admin' || b.password !== this.password) return [401, { error: 'Invalid login or password' }];
      this.session = randomUUID(); return [200, { session: this.session }];
    }
    if (!this.session || url.searchParams.get('session') !== this.session) return [401, { error: 'Invalid session' }];
    switch (command) {
      case 'system_information': return [200, { serial: 'SIM0001', product: { name: 'iDBlock' } }];
      case 'load_objects': return [200, { [b.object as string]: b.object === 'devices' ? this.devices : [] }];
      case 'create_objects': { const id = 1000 + this.devices.length; this.devices.push({ id, ...b.values[0] }); return [200, { ids: [id] }]; }
      case 'modify_objects': Object.assign(this.devices.find((d) => d.id === b.where.devices.id)!, b.values); return [200, { changes: 1 }];
      case 'create_or_modify_objects': if (b.object === 'users') this.users.set(b.values[0].id, b.values[0].name); return [200, { changes: 1 }];
      case 'destroy_objects': this.users.delete(b.where.users.id); return [200, { changes: 1 }];
      case 'set_configuration':
        // iDFace Max não conhece este campo e recusa o pedido inteiro
        if (b.general?.ihm_enterprise_mode !== undefined) return [400, { error: 'Unknown parameter ihm_enterprise_mode' }];
        for (const [k, v] of Object.entries(b)) this.config[k] = { ...this.config[k], ...(v as Record<string, string>) };
        return [200, {}];
      case 'execute_actions': this.opened.push(b.actions[0].parameters); return [200, {}];
      case 'remote_enroll':
        if (!this.users.has(b.user_id)) return [400, { error: 'User does not exist' }];
        if (this.enrollError) return [200, { success: false, error: this.enrollError, info: { match_user_id: 1 } }];
        return [200, { success: true, user_id: b.user_id, ...(b.type === 'card' ? { card_value: this.cardToEnroll } : { user_image: 'ROSTO-EM-BASE64' }) }];
      default: return [404, { error: 'Unknown command' }];
    }
  }

  /** Esquece a sessão, como quando a catraca reinicia. */
  reboot(): void { this.session = ''; }

  private get target(): string {
    const mine = this.devices.find((d) => String(d.id) === this.config.online_client?.server_id);
    if (!mine || this.config.general?.online !== '1') throw new Error('A catraca não foi configurada para perguntar.');
    return `http://${mine.ip}`;
  }
  async identify(p: Record<string, string | number>): Promise<{ event: number; message: string; user_name: string; user_id: number; actions?: { action: string; parameters: string }[] }> {
    const form = new URLSearchParams({ device_id: '1', identifier_id: '0', portal_id: '1', time: String(Math.floor(Date.now() / 1000)), user_image: 'ROSTO-EM-BASE64', uuid: randomUUID(), ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])) });
    const res = await fetch(`${this.target}/new_user_identified.fcgi`, { method: 'POST', body: form });
    return ((await res.json()) as { result: never }).result;
  }
  async turn(name: 'TURN LEFT' | 'GIVE UP'): Promise<void> {
    const m = this.config.monitor!;
    await fetch(`http://${m.hostname}:${m.port}/${m.path}/catra_event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: { type: 7, name, time: 1, uuid: 'x' }, device_id: 1 }) });
  }
}
