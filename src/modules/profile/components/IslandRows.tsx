import React from 'react';

import { money } from '@/lib/format';
import { Card, Row } from '@/ui';
import type { IconName } from '@/ui';

import type { Profile } from '../api';
import { monthText, periodText } from './format';

export interface IslandRowView {
  key: 'my_room' | 'service_charge' | 'city_ledger';
  icon: IconName;
  title: string;
  subtitle: string;
  /** An amount, on the right. */
  value?: string;
  /** Where it opens: the module's own entry route. */
  route: string;
}

/**
 * The rows of ON THE ISLAND: My room, Service charge and City ledger. A row is there only when its module is installed in this
 * build (`installed(id)`) and the portal had a value for the person (the parts are null when there is none). `installed` is the
 * module registry's `has`, passed in so this stays a plain function.
 */
export function islandRows(island: Profile['onIsland'], installed: (moduleId: string) => boolean): IslandRowView[] {
  const rows: IslandRowView[] = [];

  if (island.room && installed('my_room')) {
    const { roomNumber, block } = island.room;
    rows.push({
      key: 'my_room',
      icon: 'bed',
      title: 'My room',
      subtitle: block ? `Room ${roomNumber} · Block ${block}` : `Room ${roomNumber}`,
      route: '/m/my_room',
    });
  }

  if (island.serviceCharge && installed('service_charge')) {
    rows.push({
      key: 'service_charge',
      icon: 'coins',
      title: 'Service charge',
      subtitle: monthText(island.serviceCharge.month) || 'Latest month',
      value: money(island.serviceCharge.amount, 'USD'),
      route: '/m/service_charge',
    });
  }

  if (island.cityLedger && installed('city_ledger')) {
    rows.push({
      key: 'city_ledger',
      icon: 'book',
      title: 'City ledger',
      subtitle: periodText(island.cityLedger.period) || 'This period',
      value: money(island.cityLedger.amount, 'USD'),
      route: '/m/city_ledger',
    });
  }

  return rows;
}

export interface IslandRowsProps {
  rows: IslandRowView[];
  onOpen: (route: string) => void;
}

/** ON THE ISLAND as one card of rows that open the module screens. Renders nothing when no row qualifies. */
export function IslandRows({ rows, onOpen }: IslandRowsProps) {
  if (rows.length === 0) return null;
  return (
    <Card testID="island-card">
      {rows.map((row) => (
        <Row
          key={row.key}
          testID={`island-${row.key}`}
          icon={row.icon}
          title={row.title}
          subtitle={row.subtitle}
          value={row.value}
          onPress={() => onOpen(row.route)}
          accessibilityHint={`Opens ${row.title}`}
        />
      ))}
    </Card>
  );
}
