import {useState} from 'react';

type GattCharacteristic = {
  uuid: string;
  value?: DataView | null;
  properties: { read?: boolean; write?: boolean; writeWithoutResponse?: boolean; notify?: boolean; indicate?: boolean };
  readValue(): Promise<DataView>;
  startNotifications(): Promise<GattCharacteristic>;
  addEventListener(type: 'characteristicvaluechanged', listener: (event: Event) => void): void;
};
type GattService = {
  uuid: string;
  getCharacteristic(uuid: string | number): Promise<GattCharacteristic>;
  getCharacteristics(): Promise<GattCharacteristic[]>;
};
type GattServer = { getPrimaryService(uuid: string | number): Promise<GattService>; disconnect(): void };
type BluetoothDevice = {
  name?: string | null;
  gatt?: GattServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
};
type BluetoothRequest = {
  requestDevice(options: { acceptAllDevices: boolean; optionalServices: Array<string | number> }): Promise<BluetoothDevice>;
};
type VendorServiceInfo = { uuid: string; characteristics: GattCharacteristic[] };
type VendorPacket = { serviceUuid: string; characteristicUuid: string; time: string; hex: string };
type Reading = { value: number; time: string };

const vendorServiceUuids = [
  '00002760-0000-1000-8000-00805f9b34fb',
  '000027f0-0000-1000-8000-00805f9b34fb',
] as const;

const colors = {
  ink: '#102b32',
  muted: '#60777d',
  teal: '#087f82',
  pale: '#eaf6f5',
  line: '#d8e7e6',
  white: '#ffffff',
  warning: '#9a6214',
};

function parseHeartRate(data: DataView): number | null {
  if (data.byteLength < 2) return null;
  const flags = data.getUint8(0);
  return flags & 1
    ? data.byteLength >= 3 ? data.getUint16(1, true) : null
    : data.getUint8(1);
}

function parseSfloat(data: DataView, offset: number): number | null {
  if (data.byteLength < offset + 2) return null;
  const raw = data.getUint16(offset, true);
  let mantissa = raw & 0x0fff;
  if (mantissa >= 0x0800) mantissa -= 0x1000;
  let exponent = (raw >> 12) & 0x0f;
  if (exponent >= 8) exponent -= 16;
  const value = mantissa * Math.pow(10, exponent);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function parseFastrackBpmEstimate(serviceUuid: string, characteristicUuid: string, data: DataView): number | null {
  // Experimental correlation from the user's sample: 0x40 + 0x10 matched the watch's 80 BPM.
  // Keep it separate from the standard HR reading until another sample confirms the encoding.
  if (
    serviceUuid.toLowerCase() !== '000027f0-0000-1000-8000-00805f9b34fb' ||
    characteristicUuid.toLowerCase() !== '000027f2-0000-1000-8000-00805f9b34fb' ||
    data.byteLength < 3 ||
    data.getUint8(0) !== 0x07
  ) return null;
  const estimate = data.getUint8(1) + data.getUint8(2);
  return estimate >= 30 && estimate <= 220 ? estimate : null;
}

export default function BluetoothTestPage() {
  const [supported] = useState(() => typeof navigator !== 'undefined' && 'bluetooth' in navigator);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [status, setStatus] = useState('Ready to connect');
  const [error, setError] = useState('');
  const [heartRate, setHeartRate] = useState<Reading | null>(null);
  const [oxygen, setOxygen] = useState<Reading | null>(null);
  const [services, setServices] = useState<string[]>([]);
  const [vendorServices, setVendorServices] = useState<VendorServiceInfo[]>([]);
  const [vendorValues, setVendorValues] = useState<Record<string, string>>({});
  const [vendorListening, setVendorListening] = useState<Record<string, boolean>>({});
  const [vendorMessages, setVendorMessages] = useState<Record<string, string>>({});
  const [vendorPackets, setVendorPackets] = useState<VendorPacket[]>([]);
  const [candidateHeartRate, setCandidateHeartRate] = useState<Reading | null>(null);
  const [server, setServer] = useState<GattServer | null>(null);

  function disconnect() {
    server?.disconnect();
    setServer(null);
    setConnected(false);
    setServices([]);
    setVendorServices([]);
    setVendorValues({});
    setVendorListening({});
    setVendorMessages({});
    setVendorPackets([]);
    setCandidateHeartRate(null);
    setStatus('Disconnected');
    setError('');
  }

  async function listenToVendorCharacteristic(service: VendorServiceInfo, characteristic: GattCharacteristic) {
    const key = service.uuid + '/' + characteristic.uuid;
    if (vendorListening[key]) return;
    characteristic.addEventListener('characteristicvaluechanged', event => {
      const value = (event.target as GattCharacteristic).value;
      if (!value) return;
      const hex = Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
        .map(byte => byte.toString(16).padStart(2, '0')).join(' ');
      const packet: VendorPacket = {
        serviceUuid: service.uuid,
        characteristicUuid: characteristic.uuid,
        time: new Date().toLocaleTimeString(),
        hex: hex || '(empty)',
      };
      setVendorValues(current => ({...current, [key]: packet.hex}));
      setVendorPackets(current => [packet, ...current].slice(0, 100));
      const bpmEstimate = parseFastrackBpmEstimate(service.uuid, characteristic.uuid, value);
      if (bpmEstimate !== null) setCandidateHeartRate({value: bpmEstimate, time: packet.time});
    });
    await characteristic.startNotifications();
    setVendorListening(current => ({...current, [key]: true}));
    setVendorMessages(current => ({...current, [key]: 'Listening; start the measurement on the watch'}));
  }

  async function listenToAllVendorChannels() {
    let count = 0;
    for (const service of vendorServices) {
      for (const characteristic of service.characteristics) {
        if (!characteristic.properties.notify && !characteristic.properties.indicate) continue;
        const key = service.uuid + '/' + characteristic.uuid;
        if (vendorListening[key]) continue;
        await listenToVendorCharacteristic(service, characteristic);
        count += 1;
      }
    }
    setStatus(count
      ? 'Listening on ' + count + ' additional watch channel(s). Start a fresh heart-rate measurement now.'
      : 'All available watch notification channels are already listening. Start a fresh heart-rate measurement now.');
  }

  async function connect() {
    const bluetooth = (navigator as Navigator & { bluetooth?: BluetoothRequest }).bluetooth;
    if (!bluetooth) {
      setError('Web Bluetooth is unavailable in this browser. Open this HTTPS page in desktop Chrome or Edge.');
      return;
    }

    setConnecting(true);
    setError('');
    setHeartRate(null);
    setOxygen(null);
    setServices([]);
    setVendorServices([]);
    setVendorValues({});
    setVendorListening({});
    setVendorMessages({});
    setVendorPackets([]);
    setCandidateHeartRate(null);
    setStatus('Choose your watch in the Bluetooth picker');

    try {
      const device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [0x180d, 0x1822, ...vendorServiceUuids],
      });
      setDeviceName(device.name || 'Bluetooth device');
      const gatt = await device.gatt?.connect();
      if (!gatt) throw new Error('The watch did not open a Bluetooth connection.');
      setServer(gatt);
      setConnected(true);
      setStatus('Connected. Checking for standard health measurements.');
      device.addEventListener('gattserverdisconnected', () => {
        setConnected(false);
        setServer(null);
        setStatus('Watch disconnected');
      });

      const found: string[] = [];
      try {
        const service = await gatt.getPrimaryService(0x180d);
        const measurement = await service.getCharacteristic(0x2a37);
        measurement.addEventListener('characteristicvaluechanged', event => {
          const value = (event.target as GattCharacteristic).value;
          if (!value) return;
          const bpm = parseHeartRate(value);
          if (bpm !== null) setHeartRate({value: bpm, time: new Date().toLocaleTimeString()});
        });
        await measurement.startNotifications();
        found.push('Heart rate');
        setServices([...found]);
      } catch {
        // The service is optional; many consumer watches do not expose it.
      }

      try {
        const service = await gatt.getPrimaryService(0x1822);
        const measurement = await service.getCharacteristic(0x2a5e);
        measurement.addEventListener('characteristicvaluechanged', event => {
          const value = (event.target as GattCharacteristic).value;
          if (!value || value.byteLength < 3) return;
          const spo2 = parseSfloat(value, 1);
          const pulse = parseSfloat(value, 3);
          if (spo2 !== null) setOxygen({value: Math.round(spo2 * 10) / 10, time: new Date().toLocaleTimeString()});
          if (pulse !== null) setHeartRate(current => current ?? {value: Math.round(pulse), time: new Date().toLocaleTimeString()});
        });
        await measurement.startNotifications();
        found.push('Pulse oximeter');
        setServices([...found]);
      } catch {
        // The service is optional; many consumer watches do not expose it.
      }

      const exposed: VendorServiceInfo[] = [];
      for (const uuid of vendorServiceUuids) {
        try {
          const service = await gatt.getPrimaryService(uuid);
          const characteristics = await service.getCharacteristics();
          exposed.push({uuid: service.uuid, characteristics});
        } catch {
          // A vendor service may not be exposed to this website.
        }
      }
      setVendorServices(exposed);

      if (found.length) {
        setStatus('Connected. Waiting for the watch to send a measurement.');
      } else {
        setStatus('Connected, but no standard health measurement has arrived.');
        setError(exposed.length
          ? 'The watch exposes custom Bluetooth services. Their characteristics are listed below; inspect only readable or notification characteristics to see whether they carry health data.'
          : 'This connection did not expose standard health services or the listed custom services to the website.');
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      if (/cancel|abort/i.test(message)) {
        setStatus('Scan cancelled');
        setError('Click Scan again and choose the watch in Chrome or Edge.');
      } else {
        setStatus('Could not connect');
        setError(message);
      }
    } finally {
      setConnecting(false);
    }
  }

  const cardStyle = {
    border: '1px solid ' + colors.line,
    borderRadius: 18,
    background: colors.white,
    padding: 22,
    minHeight: 145,
    boxShadow: '0 12px 35px rgba(16,43,50,.05)',
  } as const;

  const metric = (label: string, value: Reading | null, empty: string) => (
    <article style={cardStyle}>
      <div style={{fontSize: 12, fontWeight: 800, color: colors.muted, letterSpacing: '.1em', textTransform: 'uppercase'}}>{label}</div>
      <div style={{fontSize: 32, fontWeight: 800, color: colors.ink, margin: '15px 0 5px'}}>
        {value ? (label === 'Heart rate' || label.toLowerCase().includes('bpm') ? value.value + ' BPM' : value.value + '%') : '—'}
      </div>
      <div style={{fontSize: 13, color: colors.muted}}>{value ? 'Received at ' + value.time : empty}</div>
    </article>
  );

  return (
    <main style={{minHeight: '100vh', background: 'linear-gradient(145deg, #e9f7f6, #f7fafb 48%, #edf3f7)', color: colors.ink, padding: '32px 18px 64px', fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif'}}>
      <div style={{maxWidth: 980, margin: '0 auto'}}>
        <nav style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, marginBottom: 44}}>
          <a href="/" style={{color: colors.teal, fontWeight: 800, textDecoration: 'none'}}>← LifeTwin home</a>
          <span style={{border: '1px solid #b9dcda', borderRadius: 99, padding: '8px 12px', color: colors.teal, fontSize: 11, fontWeight: 800, letterSpacing: '.12em'}}>WATCH CONNECTION TEST</span>
        </nav>

        <header style={{maxWidth: 780, marginBottom: 26}}>
          <div style={{fontSize: 12, fontWeight: 800, letterSpacing: '.16em', color: colors.teal, textTransform: 'uppercase'}}>Fastrack Jupiter S1 · 38136PP03K</div>
          <h1 style={{fontSize: 'clamp(36px, 7vw, 64px)', lineHeight: 1.03, letterSpacing: '-.045em', margin: '14px 0'}}>Connect your watch directly to LifeTwin.</h1>
          <p style={{fontSize: 18, lineHeight: 1.65, color: colors.muted, margin: 0}}>This test uses Bluetooth from the website. It does not install or require another Android app.</p>
        </header>

        <section style={{border: '1px solid ' + colors.line, borderRadius: 22, background: 'rgba(255,255,255,.88)', padding: 24, boxShadow: '0 18px 50px rgba(16,43,50,.07)'}}>
          <h2 style={{fontSize: 20, margin: '0 0 8px'}}>Connect the watch</h2>
          <p style={{color: colors.muted, lineHeight: 1.6, margin: 0}}>Open this page on your laptop in Chrome or Edge. Turn on laptop Bluetooth, wake the watch, and temporarily switch off Bluetooth on your Moto G45 so the Fastrack app releases it. Do not unpair the watch from your phone.</p>
          <div style={{display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 18}}>
            <button type="button" disabled={!supported || connecting || connected} onClick={() => { void connect(); }} style={{border: 0, borderRadius: 12, padding: '13px 18px', color: '#fff', background: supported ? colors.teal : '#87999c', fontWeight: 800, fontSize: 15, cursor: supported ? 'pointer' : 'not-allowed'}}>
              {connecting ? 'Checking watch…' : connected ? 'Watch connected' : 'Scan for Bluetooth watch'}
            </button>
            {connected && <button type="button" onClick={disconnect} style={{border: '1px solid ' + colors.line, borderRadius: 12, padding: '12px 16px', background: '#fff', color: colors.ink, fontWeight: 700, cursor: 'pointer'}}>Disconnect</button>}
            <span style={{color: colors.muted, fontSize: 14}}>{status}</span>
          </div>
          {!supported && <p role="alert" style={{color: colors.warning, lineHeight: 1.5}}>Web Bluetooth is not available here. Use Chrome or Edge on a laptop over HTTPS.</p>}
          {deviceName && <p style={{color: colors.muted, marginBottom: 0}}>Selected device: <strong>{deviceName}</strong></p>}
          {error && <p role="alert" style={{color: colors.warning, lineHeight: 1.55, marginBottom: 0}}>{error}</p>}
        </section>

        <section style={{marginTop: 18}}>
          <h2 style={{fontSize: 20, marginBottom: 12}}>Live readings from this connection</h2>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12}}>
            {metric('Heart rate', heartRate, services.includes('Heart rate') ? 'Service found; waiting for a reading' : connected ? 'Not exposed by this connection' : 'Not checked yet')}
            {metric('BPM estimate · Experimental', candidateHeartRate, candidateHeartRate ? 'Tentative 27F2 decoding from your 80 BPM sample; compare with the watch.' : 'Waiting for a matching 27F2 packet')}
            {metric('SpO₂', oxygen, services.includes('Pulse oximeter') ? 'Service found; waiting for a reading' : connected ? 'Not exposed by this connection' : 'Not checked yet')}
            <article style={cardStyle}>
              <div style={{fontSize: 12, fontWeight: 800, color: colors.muted, letterSpacing: '.1em', textTransform: 'uppercase'}}>Sleep</div>
              <div style={{fontSize: 24, fontWeight: 800, color: colors.ink, margin: '15px 0 5px'}}>Not available over standard BLE</div>
              <div style={{fontSize: 13, color: colors.muted}}>Sleep needs a documented watch protocol or a phone health-data bridge.</div>
            </article>
          </div>
        </section>

        <section style={{marginTop: 18, border: '1px solid ' + colors.line, borderRadius: 18, background: '#fff', padding: 22}}>
          <h2 style={{fontSize: 18, margin: '0 0 8px'}}>Custom Bluetooth services</h2>
          <p style={{color: colors.muted, lineHeight: 1.6, margin: '0 0 14px'}}>These are the two extra services reported by your watch. LifeTwin lists their characteristic IDs and capabilities. It never sends a command or writes data to the watch. Use Read once or Listen only when offered, then start a measurement on your watch and share the IDs and values shown.</p>
          {!connected && <p style={{color: colors.muted, margin: 0}}>Connect the watch to inspect these services from this page.</p>}
          {connected && vendorServices.length === 0 && <p style={{color: colors.muted, margin: 0}}>The custom services were not exposed to this page. Keep the watch connected and check that another app is not holding its Bluetooth connection.</p>}
          {connected && vendorServices.length > 0 && <div style={{display: 'flex', flexWrap: 'wrap', gap: 9, alignItems: 'center', marginBottom: 14}}>
            <button type="button" onClick={() => { void listenToAllVendorChannels(); }} style={{border: 0, borderRadius: 9, padding: '10px 13px', background: colors.teal, color: '#fff', fontWeight: 800, cursor: 'pointer'}}>Listen on all data channels</button>
            <button type="button" onClick={() => setVendorPackets([])} style={{border: '1px solid ' + colors.line, borderRadius: 9, padding: '9px 12px', background: '#fff', color: colors.ink, fontWeight: 700, cursor: 'pointer'}}>Clear packet log</button>
            <span style={{fontSize: 13, color: colors.muted}}>{vendorPackets.length} notification packet(s) captured in this tab</span>
          </div>}
          {vendorPackets.length > 0 && <div style={{border: '1px solid ' + colors.line, borderRadius: 12, padding: 13, marginBottom: 14, background: colors.pale}}>
            <div style={{fontWeight: 800, marginBottom: 8}}>Recent watch packets · newest first</div>
            <div style={{display: 'grid', gap: 6, maxHeight: 240, overflowY: 'auto'}}>
              {vendorPackets.slice(0, 30).map((packet, index) => (
                <div key={packet.time + packet.characteristicUuid + index} style={{fontSize: 12, lineHeight: 1.5}}>
                  <span style={{color: colors.muted}}>{packet.time} · {packet.characteristicUuid.slice(4, 8)} · </span>
                  <span style={{fontFamily: 'ui-monospace, SFMono-Regular, monospace', wordBreak: 'break-all'}}>{packet.hex}</span>
                </div>
              ))}
            </div>
          </div>}
          {vendorServices.map(service => (
            <div key={service.uuid} style={{borderTop: '1px solid ' + colors.line, paddingTop: 14, marginTop: 14}}>
              <div style={{fontWeight: 800, color: colors.ink, wordBreak: 'break-all'}}>Service: {service.uuid}</div>
              {service.characteristics.length === 0
                ? <p style={{color: colors.muted, marginBottom: 0}}>No characteristics were returned for this service.</p>
                : <div style={{display: 'grid', gap: 10, marginTop: 10}}>
                    {service.characteristics.map(characteristic => {
                      const key = service.uuid + '/' + characteristic.uuid;
                      const capabilities = [
                        characteristic.properties.read && 'read',
                        characteristic.properties.notify && 'notify',
                        characteristic.properties.indicate && 'indicate',
                        characteristic.properties.write && 'write',
                        characteristic.properties.writeWithoutResponse && 'write without response',
                      ].filter(Boolean).join(' · ') || 'no read/notify/write properties reported';
                      return (
                        <div key={key} style={{border: '1px solid ' + colors.line, borderRadius: 12, padding: 13, background: colors.pale}}>
                          <div style={{fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 13, wordBreak: 'break-all'}}>{characteristic.uuid}</div>
                          <div style={{fontSize: 12, color: colors.muted, marginTop: 5}}>Capabilities: {capabilities}</div>
                          <div style={{display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10}}>
                            {characteristic.properties.read && <button type="button" onClick={async () => {
                              try {
                                const value = await characteristic.readValue();
                                const hex = Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)).map(byte => byte.toString(16).padStart(2, '0')).join(' ');
                                setVendorValues(current => ({...current, [key]: hex || '(empty)'}));
                                setVendorMessages(current => ({...current, [key]: 'Read complete'}));
                              } catch (reason) {
                                setVendorMessages(current => ({...current, [key]: reason instanceof Error ? reason.message : String(reason)}));
                              }
                            }} style={{border: '1px solid ' + colors.line, borderRadius: 9, padding: '8px 11px', background: '#fff', color: colors.ink, fontWeight: 700, cursor: 'pointer'}}>Read once</button>}
                            {(characteristic.properties.notify || characteristic.properties.indicate) && <button type="button" disabled={!!vendorListening[key]} onClick={async () => {
                              try {
                                await listenToVendorCharacteristic(service, characteristic);
                              } catch (reason) {
                                setVendorMessages(current => ({...current, [key]: reason instanceof Error ? reason.message : String(reason)}));
                              }
                            }} style={{border: 0, borderRadius: 9, padding: '8px 11px', background: colors.teal, color: '#fff', fontWeight: 700, cursor: 'pointer'}}>Listen for updates</button>}
                          </div>
                          {vendorValues[key] && <div style={{fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 13, marginTop: 10, wordBreak: 'break-all'}}>Latest bytes (hex): {vendorValues[key]}</div>}
                          {vendorMessages[key] && <div style={{fontSize: 12, color: colors.muted, marginTop: 5}}>{vendorMessages[key]}</div>}
                        </div>
                      );
                    })}
                  </div>}
            </div>
          ))}
        </section>

        <section style={{marginTop: 18, border: '1px solid ' + colors.line, borderRadius: 18, background: colors.pale, padding: 22}}>
          <h2 style={{fontSize: 18, margin: '0 0 10px'}}>What this test will tell you</h2>
          <ul style={{color: colors.muted, lineHeight: 1.8, paddingLeft: 21, margin: 0}}>
            <li>Whether the watch lets a browser connect directly over Bluetooth.</li>
            <li>Whether it publishes standard heart-rate or pulse-oximeter measurements.</li>
            <li>If it connects but publishes neither, the watch uses a private protocol; the website cannot read those values directly without protocol support.</li>
          </ul>
          <p style={{fontSize: 13, color: colors.muted, lineHeight: 1.6, marginBottom: 0}}>This prototype keeps readings in the open browser tab and does not upload them. Chrome or Edge asks you to choose a Bluetooth device after you press Scan. Cancel if you cannot identify the watch. Bluetooth permissions apply only to this website/browser.</p>
        </section>
      </div>
    </main>
  );
}
