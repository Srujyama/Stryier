/**
 * ScheduleBuilder — beginner-friendly cron expression builder.
 * Replaces raw cron text input with dropdowns and presets.
 */
import { useState, useEffect } from 'react';
import { Clock, HelpCircle } from 'lucide-react';

interface Props {
  value: string;
  onChange: (cron: string) => void;
}

type Frequency = 'every-minute' | 'every-5-min' | 'every-15-min' | 'every-30-min' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const DAYS_OF_WEEK = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '0', label: 'Sunday' },
];

function cronToHuman(cron: string): string {
  if (!cron) return 'Not set';
  const parts = cron.split(' ');
  if (parts.length !== 5) return cron;
  const [min, hour, dom, , dow] = parts;

  if (cron === '* * * * *') return 'Every minute';
  if (cron === '*/5 * * * *') return 'Every 5 minutes';
  if (cron === '*/15 * * * *') return 'Every 15 minutes';
  if (cron === '*/30 * * * *') return 'Every 30 minutes';
  if (min !== '*' && hour === '*') return `Every hour at :${min.padStart(2, '0')}`;
  if (min !== '*' && hour !== '*' && dow === '*' && dom === '*') {
    const h = parseInt(hour);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `Daily at ${h12}:${min.padStart(2, '0')} ${ampm}`;
  }
  if (dow !== '*' && dom === '*') {
    const h = parseInt(hour);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    const dayName = DAYS_OF_WEEK.find(d => d.value === dow)?.label || dow;
    return `Every ${dayName} at ${h12}:${min.padStart(2, '0')} ${ampm}`;
  }
  if (dom !== '*') {
    const h = parseInt(hour);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `Monthly on day ${dom} at ${h12}:${min.padStart(2, '0')} ${ampm}`;
  }
  return cron;
}

function detectFrequency(cron: string): Frequency {
  if (!cron) return 'daily';
  if (cron === '* * * * *') return 'every-minute';
  if (cron === '*/5 * * * *') return 'every-5-min';
  if (cron === '*/15 * * * *') return 'every-15-min';
  if (cron === '*/30 * * * *') return 'every-30-min';
  const parts = cron.split(' ');
  if (parts.length !== 5) return 'custom';
  const [, hour, dom, , dow] = parts;
  if (hour === '*') return 'hourly';
  if (dom !== '*') return 'monthly';
  if (dow !== '*') return 'weekly';
  return 'daily';
}

export default function ScheduleBuilder({ value, onChange }: Props) {
  const [freq, setFreq] = useState<Frequency>(detectFrequency(value));
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Parse initial value
  useEffect(() => {
    if (!value) return;
    const parts = value.split(' ');
    if (parts.length === 5) {
      const [m, h] = parts;
      if (h !== '*') setHour(parseInt(h) || 9);
      if (m !== '*' && !m.startsWith('*/')) setMinute(parseInt(m) || 0);
      if (parts[4] !== '*') setDayOfWeek(parts[4]);
      if (parts[2] !== '*') setDayOfMonth(parts[2]);
    }
    setFreq(detectFrequency(value));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Build cron from selections
  useEffect(() => {
    let cron = '';
    switch (freq) {
      case 'every-minute': cron = '* * * * *'; break;
      case 'every-5-min': cron = '*/5 * * * *'; break;
      case 'every-15-min': cron = '*/15 * * * *'; break;
      case 'every-30-min': cron = '*/30 * * * *'; break;
      case 'hourly': cron = `${minute} * * * *`; break;
      case 'daily': cron = `${minute} ${hour} * * *`; break;
      case 'weekly': cron = `${minute} ${hour} * * ${dayOfWeek}`; break;
      case 'monthly': cron = `${minute} ${hour} ${dayOfMonth} * *`; break;
      case 'custom': return; // Don't overwrite manual input
    }
    if (cron && cron !== value) onChange(cron);
  }, [freq, hour, minute, dayOfWeek, dayOfMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = 'w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none appearance-none cursor-pointer';

  return (
    <div className="space-y-2.5">
      {/* Frequency selector */}
      <div>
        <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">How often</label>
        <select value={freq} onChange={e => setFreq(e.target.value as Frequency)} className={sel}>
          <option value="every-minute">Every minute</option>
          <option value="every-5-min">Every 5 minutes</option>
          <option value="every-15-min">Every 15 minutes</option>
          <option value="every-30-min">Every 30 minutes</option>
          <option value="hourly">Every hour</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
          <option value="custom">Custom (cron)</option>
        </select>
      </div>

      {/* Time picker — shown for hourly/daily/weekly/monthly */}
      {['hourly', 'daily', 'weekly', 'monthly'].includes(freq) && (
        <div className="flex gap-2">
          {freq !== 'hourly' && (
            <div className="flex-1">
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Hour</label>
              <select value={hour} onChange={e => setHour(parseInt(e.target.value))} className={sel}>
                {HOURS.map(h => {
                  const ampm = h >= 12 ? 'PM' : 'AM';
                  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
                  return <option key={h} value={h}>{h12}:00 {ampm}</option>;
                })}
              </select>
            </div>
          )}
          <div className="flex-1">
            <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Minute</label>
            <select value={minute} onChange={e => setMinute(parseInt(e.target.value))} className={sel}>
              {MINUTES.map(m => <option key={m} value={m}>:{m.toString().padStart(2, '0')}</option>)}
            </select>
          </div>
        </div>
      )}

      {/* Day of week — shown for weekly */}
      {freq === 'weekly' && (
        <div>
          <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Day of week</label>
          <select value={dayOfWeek} onChange={e => setDayOfWeek(e.target.value)} className={sel}>
            {DAYS_OF_WEEK.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </div>
      )}

      {/* Day of month — shown for monthly */}
      {freq === 'monthly' && (
        <div>
          <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Day of month</label>
          <select value={dayOfMonth} onChange={e => setDayOfMonth(e.target.value)} className={sel}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map(d => (
              <option key={d} value={d}>{d}{d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'}</option>
            ))}
          </select>
        </div>
      )}

      {/* Custom cron input */}
      {freq === 'custom' && (
        <div>
          <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Cron expression</label>
          <input value={value} onChange={e => onChange(e.target.value)}
            className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
            placeholder="minute hour day month weekday" />
          <p className="text-[9px] text-zinc-500/50 mt-1">
            Format: minute(0-59) hour(0-23) day(1-31) month(1-12) weekday(0-6, 0=Sun)
          </p>
        </div>
      )}

      {/* Human-readable preview */}
      <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 bg-zinc-500/5 rounded-lg px-2 py-1.5">
        <Clock size={10} className="shrink-0" />
        <span>{cronToHuman(value)}</span>
        <span className="text-zinc-600 ml-auto">UTC</span>
      </div>

      {/* Advanced toggle */}
      {freq !== 'custom' && (
        <button onClick={() => { setShowAdvanced(!showAdvanced); if (!showAdvanced) setFreq('custom'); }}
          className="text-[9px] text-zinc-500/60 hover:text-zinc-400 transition-colors flex items-center gap-1">
          <HelpCircle size={9} /> {showAdvanced ? 'Use simple mode' : 'Need a custom schedule? Use cron syntax'}
        </button>
      )}
    </div>
  );
}
