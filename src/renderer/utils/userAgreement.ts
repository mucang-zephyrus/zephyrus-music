import agreementMarkdown from '../../../用户协议.md?raw';

export const userAgreementText = agreementMarkdown.replace(
  '<!-- test-build-notice -->',
  () => __TEST_AGREEMENT_NOTICE__
);
