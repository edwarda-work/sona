// Single source of truth for the status phases a frame may report.
// Loaded by the isolated bridge, the service worker (importScripts) and the
// popup. Anything outside these lists is dropped at the trust boundary.
const SonaStatus = (() => {
  const channel = (type, prefix, phases, labels, priority) => Object.freeze({
    type,
    prefix,
    phases: new Set(phases), // Object.freeze cannot lock a Set; treat as read-only.
    labels: Object.freeze(labels),
    // Order used to summarise several frames into one tab status.
    priority: Object.freeze(priority)
  });

  const microphone = channel(
    'sona.status',
    'sona.status.',
    ['off', 'ready', 'starting', 'filtering', 'fallback'],
    {
      off: 'Off',
      ready: 'Ready for a call or meeting',
      starting: 'Starting microphone filter…',
      filtering: 'Filtering your microphone',
      fallback: 'Using original microphone — filtering stopped'
    },
    // A partial failure must stay visible, so fallback outranks filtering.
    ['fallback', 'filtering', 'starting', 'ready']
  );

  const incoming = channel(
    'sona.incoming',
    'sona.incoming.',
    ['off', 'listening', 'starting', 'filtering', 'fallback', 'uncaught'],
    {
      off: 'Off',
      listening: 'Waiting for a caller',
      starting: 'Starting customer audio filter…',
      filtering: 'Clearing the caller\'s audio',
      fallback: 'Using original customer audio — filtering stopped',
      uncaught: 'This call site plays audio in a way Sona can\'t filter yet'
    },
    // A frame filtering the customer outranks an "uncaught" frame, which is
    // usually unrelated page audio (ringtones, widgets).
    ['fallback', 'filtering', 'uncaught', 'starting', 'listening', 'off']
  );

  // Sent by a frame as it unloads; never stored.
  const CLOSED = 'closed';

  return Object.freeze({
    CLOSED,
    channels: Object.freeze({ microphone, incoming }),
    byType: Object.freeze({ [microphone.type]: microphone, [incoming.type]: incoming }),
    summarise(channelInfo, phases) {
      return channelInfo.priority.find(phase => phases.includes(phase));
    }
  });
})();
