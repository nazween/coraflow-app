import React, { forwardRef } from 'react';
import { StyleSheet, View, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Text, ThemeProvider } from '@/ui';
import { lightColors, type TypeRole } from '@/ui/theme';

import { CHAMPION_TROPHY_KEY, TROPHY_KEY, type PosterMatch, type PosterModel, type PosterPlace, type PosterSide } from '../posterModel';
import { TeamBadge } from './TeamBadge';
import { TrophyImage } from './TrophyImage';

/** The poster is drawn 1080 points wide, whatever the phone: the shared picture is the same on every phone. */
export const POSTER_WIDTH = 1080;

/**
 * The poster is an illustration, like the Home sky: it looks the same in light and dark mode, so it reads the light colours
 * and never the theme's current ones. Its content sits in a light `ThemeProvider`, so the badges and trophy icons it nests
 * draw light too, on every phone. Ink rules still hold: white text only on the dark blue-green, black on coral.
 */
const ink = lightColors;

const MARGIN = 60;
const GAP = 20;
const CARD_WIDTH = (POSTER_WIDTH - MARGIN * 2 - GAP) / 2;
const RADIUS = 22;
const BADGE = 64;

/** The sizes of the poster's own scale (it is a 1080 wide canvas, so they are not the app's type roles). */
const SIZE = {
  eyebrow: 22,
  title: 70,
  pill: 20,
  intro: 22,
  label: 16,
  name: 22,
  score: 34,
  vs: 22,
  footer: 16,
  big: 50,
  place: 26,
} as const;

type PosterTextProps = Omit<React.ComponentProps<typeof Text>, 'role' | 'tone' | 'style'> & {
  size: number;
  color: string;
  role?: TypeRole;
  style?: TextStyle;
};

/** Poster text: a type role for its font, an exact size and colour, and no Dynamic Type (a poster is a picture). */
function PText({ size, color, role = 'body', style, ...rest }: PosterTextProps) {
  return (
    <Text
      role={role}
      allowFontScaling={false}
      style={{
        fontSize: size,
        lineHeight: Math.round(size * 1.25),
        color,
        ...style,
      }}
      {...rest}
    />
  );
}

export interface PosterProps {
  model: PosterModel;
  /** Called with the key of a picture once it has loaded or failed. Leave it out for a preview that is never captured. */
  onImageSettled?: (key: string) => void;
  testID?: string;
}

function Side({ side, onSettled, testID }: { side: PosterSide; onSettled: (key: string | null) => void; testID: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
      <TeamBadge team={side.team} size={BADGE} onSettled={() => onSettled(side.imageKey)} testID={`${testID}-badge`} />
      <PText size={SIZE.name} color={ink.text} role="callout" numberOfLines={2} style={{ textAlign: 'center' }}>
        {side.name}
      </PText>
    </View>
  );
}

function FixtureCard({ match, onSettled }: { match: PosterMatch; onSettled: (key: string | null) => void }) {
  const testID = `poster-fixture-${match.id}`;
  return (
    <View
      testID={testID}
      style={{
        width: CARD_WIDTH,
        backgroundColor: ink.card,
        borderRadius: 18,
        padding: GAP,
        gap: 12,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <PText size={SIZE.label} color={ink.tealInk}>
          {match.label}
        </PText>
        <PText size={SIZE.label} color={ink.muted} style={{ flexShrink: 1, textAlign: 'right' }}>
          {match.status ? `${match.when} · ${match.status}` : match.when}
        </PText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Side side={match.home} onSettled={onSettled} testID={`${testID}-home`} />
        <View style={{ minWidth: 110, alignItems: 'center' }}>
          {match.score !== null ? (
            <PText size={SIZE.score} color={ink.tealInk} role="title2" style={{ fontVariant: ['tabular-nums'] }}>
              {match.score}
            </PText>
          ) : (
            <PText size={SIZE.vs} color={ink.tealInk} role="title2">
              VS
            </PText>
          )}
        </View>
        <Side side={match.away} onSettled={onSettled} testID={`${testID}-away`} />
      </View>
    </View>
  );
}

function KnockoutBox({ match, label, onSettled }: { match: PosterMatch; label: string; onSettled: (key: string | null) => void }) {
  const testID = `poster-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <View
      testID={testID}
      style={{
        width: CARD_WIDTH,
        backgroundColor: ink.card,
        borderRadius: RADIUS,
        padding: GAP,
        gap: 12,
      }}
    >
      <PText size={24} color={ink.tealInk} role="callout" style={{ textAlign: 'center' }}>
        {label}
      </PText>
      <PText size={SIZE.label} color={ink.muted} style={{ textAlign: 'center' }}>
        {match.when}
      </PText>
      {(['home', 'away'] as const).map((key) => {
        const side = match[key];
        return (
          <View
            key={key}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 16,
              backgroundColor: ink.bg,
              borderRadius: 14,
              padding: 14,
            }}
          >
            <TeamBadge team={side.team} size={BADGE} onSettled={() => onSettled(side.imageKey)} testID={`${testID}-${key}-badge`} />
            <PText size={SIZE.name} color={side.team ? ink.text : ink.muted} role="callout" numberOfLines={2} style={{ flex: 1 }}>
              {side.name}
            </PText>
            {match.score !== null ? (
              <PText
                size={SIZE.score}
                color={match.winner === key ? ink.tealInk : ink.text}
                role="title2"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {key === 'home' ? match.homeScore : match.awayScore}
              </PText>
            ) : null}
          </View>
        );
      })}
      {match.decided !== '' ? (
        <PText size={SIZE.label} color={ink.tealInk} style={{ textAlign: 'center' }}>
          {match.decided}
        </PText>
      ) : null}
    </View>
  );
}

function PlaceRow({ place, onSettled }: { place: PosterPlace; onSettled: (key: string | null) => void }) {
  const fill = [ink.coral, ink.sky, ink.pink][place.place - 1] ?? ink.fill;
  return (
    <View
      testID={`poster-place-${place.place}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 20,
        backgroundColor: ink.card,
        borderRadius: 16,
        padding: 14,
      }}
    >
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: fill,
        }}
      >
        <PText size={SIZE.place} color={ink.onCoral} role="title2">
          {String(place.place)}
        </PText>
      </View>
      <TeamBadge team={place.team} size={BADGE} onSettled={() => onSettled(place.imageKey)} testID={`poster-place-${place.place}-badge`} />
      <PText size={SIZE.place} color={ink.text} role="callout" numberOfLines={1} style={{ flex: 1 }}>
        {place.name}
      </PText>
      <PText size={SIZE.pill} color={ink.muted} style={{ textAlign: 'right' }}>
        {place.note}
      </PText>
    </View>
  );
}

/**
 * The poster, drawn as an ordinary view 1080 points wide: a blue-green gradient, the title, the date, the matches (fixtures) or
 * the qualification places, the semifinal, the final and the champion (knockout), and the trophy when there is a picture.
 * `makeImageFromView` takes the picture of this view, so it holds nothing that is drawn by another layer.
 *
 * The ref goes to the root view, which is `collapsable={false}` so Android keeps a real view for the snapshot. It is drawn off
 * screen for the capture and again, scaled down, for the preview (the scaling is the caller's: this view is always 1080 wide).
 * Flags need the headers of the nearest `FlagHeadersProvider`.
 */
export const Poster = forwardRef<View, PosterProps>(function Poster({ model, onImageSettled, testID = 'poster' }, ref) {
  const settle = (key: string | null) => {
    if (key !== null) onImageSettled?.(key);
  };
  const knockout = model.type === 'knockout';

  return (
    <ThemeProvider scheme="light">
      <View ref={ref} collapsable={false} testID={testID} style={{ width: POSTER_WIDTH, backgroundColor: ink.lagoon }}>
        <LinearGradient
          colors={[ink.lagoon, ink.skyInk, ink.tealInk]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        <View
          style={{
            paddingHorizontal: MARGIN,
            paddingTop: MARGIN,
            paddingBottom: 40,
            gap: GAP,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              gap: GAP,
            }}
          >
            <View style={{ flex: 1, gap: 14 }}>
              <PText size={SIZE.eyebrow} color={ink.card} role="callout" style={{ letterSpacing: 6 }}>
                FOOTBALL CHAMPIONSHIP
              </PText>
              <PText size={SIZE.title} color={ink.card} role="largeTitle" numberOfLines={2} testID={`${testID}-heading`}>
                {model.heading.toUpperCase()}
              </PText>
              <View
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: ink.coral,
                  borderRadius: 22,
                  paddingHorizontal: 28,
                  paddingVertical: 8,
                }}
              >
                <PText size={SIZE.pill} color={ink.onCoral} role="callout" style={{ letterSpacing: 3 }} testID={`${testID}-title`}>
                  {model.title.toUpperCase()}
                </PText>
              </View>
              <PText size={SIZE.intro} color={ink.card} testID={`${testID}-date`}>
                {model.updated}
              </PText>
            </View>
            <TrophyImage
              uri={model.trophyUri}
              width={230}
              height={320}
              color={ink.card}
              onSettled={() => settle(TROPHY_KEY)}
              testID={`${testID}-trophy`}
            />
          </View>

          <PText size={SIZE.intro} color={ink.card} testID={`${testID}-intro`}>
            {model.intro}
          </PText>

          {knockout ? (
            <>
              <View style={{ gap: 16 }}>
                {model.places.map((place) => (
                  <PlaceRow key={place.place} place={place} onSettled={settle} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: GAP, marginTop: GAP }}>
                {model.semifinal ? <KnockoutBox match={model.semifinal} label="Semifinal" onSettled={settle} /> : null}
                {model.final ? <KnockoutBox match={model.final} label="Grand Final" onSettled={settle} /> : null}
              </View>
              <View
                testID={`${testID}-champion`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 30,
                  backgroundColor: ink.card,
                  borderRadius: 26,
                  padding: 30,
                  marginTop: GAP,
                }}
              >
                <TrophyImage
                  uri={model.trophyUri}
                  width={200}
                  height={290}
                  onSettled={() => settle(CHAMPION_TROPHY_KEY)}
                  testID={`${testID}-champion-trophy`}
                />
                <View style={{ flex: 1, alignItems: 'center', gap: 16 }}>
                  <PText size={26} color={ink.tealInk} role="callout" style={{ letterSpacing: 8 }}>
                    CHAMPION
                  </PText>
                  {model.champion.team ? (
                    <TeamBadge
                      team={model.champion.team}
                      size={96}
                      onSettled={() => settle(model.champion.imageKey)}
                      testID={`${testID}-champion-badge`}
                    />
                  ) : null}
                  <PText
                    size={SIZE.big}
                    color={ink.tealInk}
                    role="title"
                    numberOfLines={2}
                    style={{ textAlign: 'center' }}
                    testID={`${testID}-champion-name`}
                  >
                    {model.champion.name}
                  </PText>
                  {model.champion.team ? null : (
                    <PText size={SIZE.pill} color={ink.muted}>
                      Winner of the Grand Final
                    </PText>
                  )}
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
                {model.fixtures.map((match) => (
                  <FixtureCard key={match.id} match={match} onSettled={settle} />
                ))}
              </View>
              <View
                style={{
                  borderRadius: 18,
                  borderWidth: 2,
                  borderStyle: 'dashed',
                  borderColor: ink.card,
                  padding: GAP,
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <PText size={18} color={ink.card} role="callout" style={{ letterSpacing: 2 }}>
                  THEN THE KNOCKOUT
                </PText>
                <PText size={17} color={ink.card} style={{ textAlign: 'center' }}>
                  Semifinal: 2nd v 3rd · Grand Final: 1st v semifinal winner
                </PText>
              </View>
            </>
          )}

          <PText size={SIZE.footer} color={ink.card} style={{ textAlign: 'center', letterSpacing: 3, marginTop: GAP }}>
            CORA CORA MALDIVES · STAFF PORTAL
          </PText>
        </View>
      </View>
    </ThemeProvider>
  );
});
