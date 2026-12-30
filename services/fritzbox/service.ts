import type { Connector } from '../../packages/schema/src/connector.ts';

// The UPnP part of the Fritzbox answers without a login, so none is asked for.
// It has to be allowed under Home network > Network > Network settings.
async function soap(text: Parameters<Connector['poll']>[0]['text'], control: string, service: string, action: string) {
  const answer = await text(`/igdupnp/control/${control}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `urn:schemas-upnp-org:service:${service}:1#${action}` },
    body: `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action} xmlns:u="urn:schemas-upnp-org:service:${service}:1"/></s:Body></s:Envelope>`,
  });
  return (tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(answer)?.[1] ?? '';
}

const mbit = (bytes: number) => (bytes * 8) / 1e6;
const gigabytes = (bytes: number) => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(2)} TB` : `${(bytes / 1e9).toFixed(1)} GB`);

export const connector: Connector = {
  fields: [{ id: 'url' }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ text, t, memory }) {
    const [rates, status] = await Promise.all([
      soap(text, 'WANCommonIFC1', 'WANCommonInterfaceConfig', 'GetAddonInfos'),
      soap(text, 'WANIPConn1', 'WANIPConnection', 'GetStatusInfo'),
    ]);
    const down = mbit(Number(rates('NewByteReceiveRate')));
    const up = mbit(Number(rates('NewByteSendRate')));
    const history = (memory.history = [...((memory.history as number[]) ?? []), down].slice(-60)) as number[];
    const peak = Math.max(1, ...history);
    const online = status('NewConnectionStatus') === 'Connected';
    return {
      active: false,
      alerts: online ? [] : [{ id: 'offline', level: 'error', title: t('offline'), text: t('offlineText') }],
      views: [{
        id: 'traffic', label: t('traffic'),
        body: {
          type: 'spark', number: down.toFixed(1), sub: t('rates', { up: up.toFixed(1) }),
          points: history.map((v) => v / peak), from: t('since'),
        },
      }, {
        id: 'total', label: t('total'),
        body: {
          type: 'list', number: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesReceived64') || rates('NewTotalBytesReceived'))), sub: t('received'),
          rows: [
            { title: t('sent'), value: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesSent64') || rates('NewTotalBytesSent'))) },
            { title: t('connected'), value: t('hours', { count: Math.floor(Number(status('NewUptime')) / 3600) }) },
          ],
        },
      }],
    };
  },
};
