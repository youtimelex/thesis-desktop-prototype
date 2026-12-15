import {
  Button, DropdownMenu, DropdownMenuContent,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@vini-ds/ui';
import { useEffect, useState } from 'react';
import { microphoneName } from './microphone.ts';

type Props = {
  deviceId?: string;
  activeLabel?: string;
  savedLabel?: string;
  disabled: boolean;
  onSelect: (deviceId?: string, label?: string) => void;
};

export function RecorderMicrophonePicker({ deviceId, activeLabel, savedLabel, disabled, onSelect }: Props) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices) return;
    let active = true;
    const readDevices = () => {
      void mediaDevices.enumerateDevices().then(items => {
        if (active) setDevices(items.filter(item => item.kind === 'audioinput'));
      }).catch(() => { if (active) setDevices([]); });
    };
    readDevices();
    mediaDevices.addEventListener('devicechange', readDevices);
    return () => {
      active = false;
      mediaDevices.removeEventListener('devicechange', readDevices);
    };
  }, [open, activeLabel]);

  const defaultInput = devices.find(device => device.deviceId === 'default') ?? devices[0];
  const namedDefault = defaultInput?.groupId && devices.find(device => device.deviceId !== 'default'
    && device.groupId === defaultInput.groupId && device.label);
  const defaultLabel = microphoneName(namedDefault ? namedDefault.label : defaultInput?.label);
  const options = devices.filter(device => device.deviceId && device.deviceId !== 'default');
  const labelFor = (value?: string) => value
    ? microphoneName(options.find(device => device.deviceId === value)?.label)
    : defaultLabel;
  const label = activeLabel ?? labelFor(deviceId) ?? savedLabel;
  return <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger render={<Button variant="secondary" size="500" disabled={disabled}
      endIcon="keyboard_arrow_down" className="dictaphone-microphone"
      aria-label={label ? `Микрофон: ${label}` : 'Выбрать микрофон'} title={label}>
      {label ?? 'Выбрать микрофон'}
    </Button>} />
    <DropdownMenuContent side="top" align="end" aria-label="Микрофон">
      <DropdownMenuRadioGroup value={deviceId ?? 'default'} onValueChange={value => {
        const selection = value === 'default' ? undefined : value;
        onSelect(selection, labelFor(selection));
      }}>
        <DropdownMenuRadioItem value="default" closeOnClick>По умолчанию</DropdownMenuRadioItem>
        {options.map((device, index) => <DropdownMenuRadioItem key={device.deviceId} value={device.deviceId} closeOnClick>
          {device.label || `Микрофон ${index + 1}`}
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}
