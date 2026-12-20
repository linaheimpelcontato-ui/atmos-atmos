import { describe, expect, it } from "vitest";
import { APPROVED_PROPOSAL_STATUSES, isApprovedProposalStatus, isSoldProposal, proposalHistoryLabel } from "./proposalStatus";

describe("commercial proposal approval", () => {
  it.each(["approved", "accepted"])("includes canonical/legacy status %s", status => {
    expect(isApprovedProposalStatus(status)).toBe(true);
    expect(APPROVED_PROPOSAL_STATUSES).toContain(status);
  });

  it.each(["draft", "sent", "negotiating", "rejected", "expired", "cancelled", "closed",
    "paid", "partial", "pending", "signed", "APPROVED", "approved ", "", null, undefined, 1])(
    "does not treat %s as approval", status => {
      expect(isApprovedProposalStatus(status)).toBe(false);
      expect(APPROVED_PROPOSAL_STATUSES).not.toContain(status);
    },
  );
});

describe("proposalHistoryLabel", () => {
  it.each([["negotiating", null, "Negociando"], ["approved", null, "Aprovada"], ["negotiating", "signed", "Contrato assinado"], ["draft", "pending", "Rascunho"]])(
    "%s + contrato %s = %s", (status, contract, label) => {
      expect(proposalHistoryLabel(status as string, contract)).toBe(label);
    },
  );

  it("contrato assinado conta como venda mesmo em negociação", () => {
    expect(isSoldProposal({ status: "negotiating", contract_status: "signed" })).toBe(true);
    expect(isSoldProposal({ status: "negotiating", contract_status: null })).toBe(false);
    expect(isSoldProposal({ status: "approved" })).toBe(true);
  });
});
