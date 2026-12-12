/**
 * Renders the main.tf of a minimal Terraform module: a single resource, which needs no provider.
 *
 * @param resource - Name of the resource
 * @param input - What the resource holds; change it to change the module
 * @returns The file's content
 */
export function renderMainTf(resource: string, input: string): string {
  return `resource "terraform_data" "${resource}" {\n  input = "${input}"\n}\n`;
}
