/**
 * Display components: the small parts that say what a row is about (an icon on a tint, a status capsule, a person's
 * picture). Import by file path from other folders until src/ui/index.ts exists (F-APP-11). The dev gallery's stories
 * are in ./stories and are also exported here as `displayStories`, as the controls folder does.
 */
export { IconCircle, type IconCircleProps, type IconCircleSize, type IconCircleTone } from './IconCircle';
export { Pill, type PillProps, type PillTone } from './Pill';
export { Avatar, avatarToneFor, initialsOf, type AvatarProps, type AvatarSize, type AvatarTone } from './Avatar';
export { stories as displayStories } from './stories';
