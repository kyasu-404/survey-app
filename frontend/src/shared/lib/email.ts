const EMAIL_PATTERN = /^[\p{L}\p{N}.!#$%&'*+/=?^_{|}~-]+@[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)+$/u;

export function isValidEmailAddress(address: string) {
  return Array.from(address).length <= 254 && EMAIL_PATTERN.test(address) && !/(^\.|\.\.|\.$)/.test(address.split("@")[0]);
}
