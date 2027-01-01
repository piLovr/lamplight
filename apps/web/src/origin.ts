import type { Container } from '@lamplight/schema';
import { t } from './i18n.ts';

/** Which stack a container comes from, to tell several of one kind apart. */
export const origin = (c: Pick<Container, 'stack' | 'name'>) => (c.stack ? t('found.stack', { stack: c.stack, name: c.name }) : t('found.alone', { name: c.name }));
