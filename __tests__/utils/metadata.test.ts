import { ACTION_INPUTS, createConfigFromInputs } from '@/utils/metadata';
import type { ActionInputMetadata } from '@/types';
import { getInput } from '@actions/core';
import { describe, expect, it, vi } from 'vitest';

describe('utils/metadata', () => {
  describe('ACTION_INPUTS', () => {
    it('should contain all expected input configurations', () => {
      const expectedInputs = [
        'semver-mode',
        'major-keywords',
        'minor-keywords',
        'patch-keywords',
        'default-semver-level',
        'analyze-pr-title',
        'default-first-tag',
        'terraform-docs-version',
        'delete-legacy-tags',
        'disable-wiki',
        'wiki-sidebar-changelog-max',
        'wiki-usage-template',
        'disable-branding',
        'modules-directory',
        'module-path-ignore',
        'module-change-exclude-patterns',
        'module-asset-exclude-patterns',
        'use-ssh-source-format',
        'github_token',
        'tag-directory-separator',
        'use-version-prefix',
        'module-ref-mode',
        'pre-release',
        'hide-no-changes-pr-comment',
      ];

      expect(Object.keys(ACTION_INPUTS)).toEqual(expect.arrayContaining(expectedInputs));
      expect(Object.keys(ACTION_INPUTS)).toHaveLength(expectedInputs.length);
    });

    it('should have correct metadata structure for required string inputs', () => {
      const stringInputs = [
        'semver-mode',
        'default-semver-level',
        'default-first-tag',
        'terraform-docs-version',
        'github_token',
        'tag-directory-separator',
        'module-ref-mode',
      ];

      for (const inputName of stringInputs) {
        const metadata = ACTION_INPUTS[inputName];
        expect(metadata).toEqual({
          configKey: expect.any(String),
          required: true,
          type: 'string',
        });
      }
    });

    it('should have correct metadata structure for optional string inputs', () => {
      expect(ACTION_INPUTS['modules-directory']).toEqual({
        configKey: 'modulesDirectory',
        required: false,
        type: 'string',
      });
    });

    it('should have correct metadata structure for required boolean inputs', () => {
      const booleanInputs = [
        'analyze-pr-title',
        'delete-legacy-tags',
        'disable-wiki',
        'disable-branding',
        'use-ssh-source-format',
        'use-version-prefix',
        'pre-release',
        'hide-no-changes-pr-comment',
      ];

      for (const inputName of booleanInputs) {
        const metadata = ACTION_INPUTS[inputName];
        expect(metadata).toEqual({
          configKey: expect.any(String),
          required: true,
          type: 'boolean',
        });
      }
    });

    it('should have correct metadata structure for required array inputs', () => {
      const arrayInputs = ['major-keywords', 'minor-keywords', 'patch-keywords'];

      for (const inputName of arrayInputs) {
        const metadata = ACTION_INPUTS[inputName];
        expect(metadata).toEqual({
          configKey: expect.any(String),
          required: true,
          type: 'array',
        });
      }
    });

    it('should have correct metadata structure for required number inputs', () => {
      const numberInputs = ['wiki-sidebar-changelog-max'];

      for (const inputName of numberInputs) {
        const metadata = ACTION_INPUTS[inputName];
        expect(metadata).toEqual({
          configKey: expect.any(String),
          required: true,
          type: 'number',
        });
      }
    });

    it('should have correct metadata structure for optional array inputs', () => {
      const optionalArrayInputs = [
        'module-path-ignore',
        'module-change-exclude-patterns',
        'module-asset-exclude-patterns',
      ];

      for (const inputName of optionalArrayInputs) {
        const metadata = ACTION_INPUTS[inputName];
        expect(metadata).toEqual({
          configKey: expect.any(String),
          required: false,
          type: 'array',
        });
      }
    });

    it('should have proper configKey mappings', () => {
      const expectedMappings: Record<string, string> = {
        'semver-mode': 'semverMode',
        'major-keywords': 'majorKeywords',
        'minor-keywords': 'minorKeywords',
        'patch-keywords': 'patchKeywords',
        'default-semver-level': 'defaultSemverLevel',
        'analyze-pr-title': 'analyzePrTitle',
        'default-first-tag': 'defaultFirstTag',
        'terraform-docs-version': 'terraformDocsVersion',
        'delete-legacy-tags': 'deleteLegacyTags',
        'disable-wiki': 'disableWiki',
        'wiki-sidebar-changelog-max': 'wikiSidebarChangelogMax',
        'wiki-usage-template': 'wikiUsageTemplate',
        'disable-branding': 'disableBranding',
        'modules-directory': 'modulesDirectory',
        'module-path-ignore': 'modulePathIgnore',
        'module-change-exclude-patterns': 'moduleChangeExcludePatterns',
        'module-asset-exclude-patterns': 'moduleAssetExcludePatterns',
        'use-ssh-source-format': 'useSSHSourceFormat',
        github_token: 'githubToken',
        'tag-directory-separator': 'tagDirectorySeparator',
        'use-version-prefix': 'useVersionPrefix',
        'module-ref-mode': 'moduleRefMode',
        'pre-release': 'preRelease',
        'hide-no-changes-pr-comment': 'hideNoChangesPrComment',
      };

      expect(Object.keys(expectedMappings)).toHaveLength(Object.keys(ACTION_INPUTS).length);

      for (const [inputName, expectedConfigKey] of Object.entries(expectedMappings)) {
        expect(ACTION_INPUTS[inputName].configKey).toBe(expectedConfigKey);
      }
    });

    it('should maintain type safety with ActionInputMetadata interface', () => {
      // This test ensures the factory functions create valid ActionInputMetadata objects
      for (const metadata of Object.values(ACTION_INPUTS)) {
        expect(metadata).toEqual(
          expect.objectContaining({
            configKey: expect.any(String),
            required: expect.any(Boolean),
            type: expect.stringMatching(/^(string|boolean|array|number)$/),
          }),
        );

        // Ensure type is properly typed
        const validTypes: ActionInputMetadata['type'][] = ['string', 'boolean', 'array', 'number'];
        expect(validTypes).toContain(metadata.type);
      }
    });
  });

  describe('createConfigFromInputs', () => {
    it('should throw a custom error if getInput fails', () => {
      const errorMessage = 'Input retrieval failed';
      vi.mocked(getInput).mockImplementation(() => {
        throw new Error(errorMessage);
      });

      expect(() => createConfigFromInputs()).toThrow(`Failed to process input 'semver-mode': ${errorMessage}`);
    });

    it('should handle non-Error objects thrown during input processing', () => {
      const errorObject = 'A plain string error';
      vi.mocked(getInput).mockImplementation(() => {
        throw errorObject;
      });

      expect(() => createConfigFromInputs()).toThrow(`Failed to process input 'semver-mode': ${String(errorObject)}`);
    });
  });
});
