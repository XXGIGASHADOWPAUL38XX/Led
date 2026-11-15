/** Internal drag payload contains only a library ID; template contents stay on the backend. */
export const TEMPLATE_DRAG_TYPE = "application/x-led-template";
export const isTemplateDrag = (transfer: DataTransfer) => transfer.types.includes(TEMPLATE_DRAG_TYPE);
export function draggedTemplate(transfer: DataTransfer) {
  const id = transfer.getData(TEMPLATE_DRAG_TYPE);
  return id && id.length <= 200 ? id : null;
}
