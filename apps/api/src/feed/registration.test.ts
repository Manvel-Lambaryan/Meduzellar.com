import { DiscoveryController } from './discovery.controller.js';
import { AppModule } from '../app.module.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { FeedModule } from './feed.module.js';
import { ProfileModule } from '../professional-network/profile.module.js';
import { FeedController } from './controller.js';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';

// Inspect the registry without bootstrapping any external services.
jest.mock('../ai/ai.module.js', () => ({ AiModule: class {} }));
jest.mock('../database-health.service.js', () => ({ DatabaseHealthService: class {} }));
jest.mock('../database.module.js', () => ({ DatabaseModule: class {} }));
jest.mock('../health.controller.js', () => ({ HealthController: class {} }));
jest.mock('../identity/identity.module.js', () => ({
  IdentityModule: { register: () => class {} },
}));
jest.mock('../marketplace/marketplace.module.js', () => ({ MarketplaceModule: class {} }));
jest.mock('../messenger/messenger.module.js', () => ({ MessengerModule: class {} }));
jest.mock('../organizations/organizations.module.js', () => ({ OrganizationsModule: class {} }));
jest.mock('../professional-network/profile.module.js', () => ({ ProfileModule: class {} }));
test('conditional Feed and existing profile registration require both gates', () => {
  const identity = {} as IdentityConfig;
  for (const config of [undefined, identity])
    for (const enabled of [true, false]) {
      const imports = AppModule.create(config, undefined, enabled).imports!;
      expect(imports.includes(FeedModule)).toBe(Boolean(config && enabled));
      expect(imports.includes(ProfileModule)).toBe(Boolean(config && enabled));
    }
});
test('controller routes do not duplicate the global version prefix or collide', () => {
  const base = Reflect.getMetadata(PATH_METADATA, FeedController);
  expect(base).toBe('network/feed/posts');
  const methods = Object.values(Object.getOwnPropertyDescriptors(FeedController.prototype))
    .map((d) => d.value)
    .filter((fn) => fn && Reflect.hasMetadata(METHOD_METADATA, fn));
  const paths = methods.map((fn) =>
    [Reflect.getMetadata(METHOD_METADATA, fn), base, Reflect.getMetadata(PATH_METADATA, fn)].join(
      '/',
    ),
  );
  expect(new Set(paths).size).toBe(10);
  expect(paths).toHaveLength(10);
});

test('discovery uses five version-relative routes and registers in the Feed module', () => {
  expect(Reflect.getMetadata('controllers', FeedModule)).toContain(DiscoveryController);
  expect(Reflect.getMetadata(PATH_METADATA, DiscoveryController)).toBe('network/feed/discovery');
  const methods = Object.values(Object.getOwnPropertyDescriptors(DiscoveryController.prototype))
    .map((d) => d.value)
    .filter((fn) => fn && Reflect.hasMetadata(METHOD_METADATA, fn));
  expect(methods.map((fn) => Reflect.getMetadata(PATH_METADATA, fn)).sort()).toEqual([
    'page',
    'refresh',
    'settings',
    'settings',
    'suggestions',
  ]);
  expect(
    new Set(
      methods.map((fn) =>
        [Reflect.getMetadata(METHOD_METADATA, fn), Reflect.getMetadata(PATH_METADATA, fn)].join(
          '/',
        ),
      ),
    ).size,
  ).toBe(5);
});
