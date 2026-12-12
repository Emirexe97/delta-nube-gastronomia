export type OwnerExceptionsInput = { dateFrom: string; dateTo: string };
export type OwnerExceptionItemDto = {
  id: string;
  orderId: string;
  orderNumber: number;
  businessDate: string;
  amountMinor: number;
  reason: string | null;
  detail: string;
};
export type OwnerExceptionGroupDto = {
  count: number;
  amountMinor: number;
  items: OwnerExceptionItemDto[];
};
export type OwnerExceptionsDto = {
  dateFrom: string;
  dateTo: string;
  discounts: OwnerExceptionGroupDto;
  refunds: OwnerExceptionGroupDto;
  voids: OwnerExceptionGroupDto;
};
