export type ListNode<Value> = {
  value: Value,
  prev: ListNode<Value>,
  next: ListNode<Value>,
};

/**
 * A doubly linked list. Every operation takes constant time, so a large queue stays fast
 * when functions leave from the middle or retry at the front.
 */
export function createLinkedList<Value>() {
  const head = {} as ListNode<Value>;
  head.prev = head;
  head.next = head;
  let size = 0;

  const insertAfter = (prev: ListNode<Value>, value: Value) => {
    const node = { value, prev, next: prev.next };
    prev.next.prev = node;
    prev.next = node;
    size++;
    return node;
  };

  const remove = (node: ListNode<Value>) => {
    node.prev.next = node.next;
    node.next.prev = node.prev;
    size--;
  };

  const shift = (): Value | undefined => {
    if (!size) {
      return undefined;
    }
    const node = head.next;
    remove(node);
    return node.value;
  };

  return {
    size: () => size,
    push: (value: Value) => insertAfter(head.prev, value),
    unshift: (value: Value) => insertAfter(head, value),
    shift,
    remove,
  };
}
