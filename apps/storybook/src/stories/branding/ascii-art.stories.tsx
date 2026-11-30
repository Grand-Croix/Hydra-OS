import { ASCII_404S, ERROR_ASCII, HYDRA_ASCII_LOGOS, serverRack } from '@repo/ui/ascii-art';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Branding/ASCII Art',
  parameters: {
    docs: {
      description: {
        component:
          'Raw ASCII art constants and helpers from `@repo/ui/ascii-art`: the default wordmark ' +
          '(`HYDRA_ASCII_LOGOS`), 404 art (`ASCII_404S`), the system error panel (`ERROR_ASCII`), ' +
          'and the brandable `serverRack()` generator.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function AsciiBlock({ art }: { art: string }) {
  return <pre className="text-accent font-ascii text-xs leading-none">{art}</pre>;
}

export const LogoGallery: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      {HYDRA_ASCII_LOGOS.map((logo, index) => (
        <div key={index}>
          <p className="text-text-muted mb-2 font-mono text-xs">HYDRA_ASCII_LOGOS[{index}]</p>
          <AsciiBlock art={logo} />
        </div>
      ))}
    </div>
  ),
};

export const NotFound: Story = {
  render: () => <AsciiBlock art={ASCII_404S[0]} />,
};

export const SystemError: Story = {
  render: () => <AsciiBlock art={ERROR_ASCII.join('\n')} />,
};

export const ServerRack: Story = {
  render: () => <AsciiBlock art={serverRack('Hydra')} />,
};
