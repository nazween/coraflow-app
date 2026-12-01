import React, { useState } from 'react';
import { View } from 'react-native';

import { ExportButton } from '@/features/opskit';
import { Banner, Button, Card, Text, useTheme } from '@/ui';

import { EXPORT_PDF_MIME, EXPORT_XLSX_MIME, exportFileName, sheetPath } from '../../api';
import type { Sheet } from '../../schemas';

import { NO_SIGNATURE_MESSAGE } from './SignatureCard';

export interface ShareCardProps {
  sheet: Pick<Sheet, 'id' | 'period' | 'can'>;
  /**
   * Why the file cannot be made yet, or nothing. The export is built from the saved sheet, so while edits are still on their way to
   * the server (or an entry the server refused is being fixed) the buttons are dimmed and this sentence says why, as the website's
   * "Save your changes first" does.
   */
  blocked?: string | null;
  testID?: string;
}

/**
 * Share the sheet as a PDF or an Excel file (`GET /attendance-sheets/{id}/export?format=`), through the system share sheet. The server
 * only exports a sheet that has a staff signature, so without one the two buttons say why instead of failing: "Draw your signature first".
 */
export function ShareCard({ sheet, blocked = null, testID = 'attendance-share' }: ShareCardProps) {
  const { space } = useTheme();
  const [explain, setExplain] = useState(false);
  const exportable = sheet.can.export;

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.md }}>
        <Text role="section" tone="lagoon" accessibilityRole="header">
          Share
        </Text>
        <Text role="subhead" tone="muted">
          Send the sheet as a file, to print it or keep it.
        </Text>
        {exportable ? (
          <View style={{ gap: space.sm }}>
            <ExportButton
              testID={`${testID}-pdf`}
              label="Share as PDF"
              path={sheetPath(sheet.id) + '/export'}
              query={{ format: 'pdf' }}
              fileName={exportFileName(sheet, 'pdf')}
              mime={EXPORT_PDF_MIME}
              icon="share"
              disabled={blocked !== null}
              block
            />
            <ExportButton
              testID={`${testID}-xlsx`}
              label="Share as Excel"
              path={sheetPath(sheet.id) + '/export'}
              query={{ format: 'xlsx' }}
              fileName={exportFileName(sheet, 'xlsx')}
              mime={EXPORT_XLSX_MIME}
              icon="share"
              disabled={blocked !== null}
              block
            />
            {blocked !== null ? (
              <Text role="caption" tone="muted" testID={`${testID}-blocked`} accessibilityLiveRegion="polite">
                {blocked}
              </Text>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Button testID={`${testID}-pdf`} variant="secondary" icon="share" label="Share as PDF" onPress={() => setExplain(true)} block />
            <Button testID={`${testID}-xlsx`} variant="secondary" icon="share" label="Share as Excel" onPress={() => setExplain(true)} block />
            {explain ? <Banner testID={`${testID}-explain`} tone="warn" title={NO_SIGNATURE_MESSAGE} message="The file needs your signature in it." /> : null}
          </View>
        )}
      </View>
    </Card>
  );
}
