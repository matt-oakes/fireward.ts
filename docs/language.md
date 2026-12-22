# The Fireward language

Fireward tries to keep things simple and easy to learn by mostly using the syntax that already exists in the two languages it generates: Firestore Rules and TypeScript. The basic steps in writing Fireward are:

1. Define a type with TypeScript-like syntax.
2. Assign it to routes written with Firestore Rules syntax. Therefore, the .ward file is essentially Firestore rules augmented with TypeScript types.

Fireward will wrap the code with the boilerplate:

```
service cloud.firestore {
  match /databases/{database}/documents {
    ...
  }
}
```

Currently, it is an error to do so yourself.

## Simple Example

```
type Name = { first: string, last?: string }
type User = { name: Name | string }

match /users/{id} is User {
  allow read: true; // will allow all reads
  allow create, update: request.auth!=null; // will only allow creates and updates if logged in AND input is of type User
  allow delete: false; // will never allow deletes
}
```

## Complete Example

```
rules_version = '2' // unnecessary, see notes on Version 2 below

type User = {

  name: { first: string, last: string }, // inline nested objects
  age?: int, // optional type
  verified: bool

  contact: Phone | Email // a union type

  // readonly prevents editing this field later (the old `const` syntax will continue to work also)
  // this works for both literals and nested objects
  readonly uid: string

  smorgasBoard: "hi" | "bye" | true | 123 // literal types, same as in TS

  friends: string[], // a list of strings (string type not validated)
  flags: [string, 'new' | 'verified', string | int, string?], // a 4-tuple, max size 4, last item optional (type IS validated)

  permissions: map // corresponds to `map` type in the rules and `Record<string, unknown>` in TS

  irrelevantType: any // translates to the `any` type in typescript and is not type checked in the rules

  location: latlng // native Firestore geolocation type

  "ハロー・ワールド": string // for valid property names see https://firebase.google.com/docs/firestore/quotas#collections_documents_and_fields

  // Custom type validation expressions can appear at the end of any type
  allow update: if data.age > prev.age // data refers to this type's incoming data, prev refers to previously stored data.
  allow write: if request.time > 123 // shorthand for create, update, delete
  allow create, update: if data.verified == true // allows to group multiple methods into a single expression
}

type Phone = { number: int, country: int }
type Email = string

function isLoggedInUser(userId) {
  let a = request.auth;
  // return keyword optional
  return a!=null && a.uid == userId;
}

match /users/{userId} is User {
  // read, write, create, update, list, get and delete conditions are allowed
  allow read, create, update: if isLoggedInUser(userId); // anti-pattern: combining reads and writes like this is possible but dangerous.
  allow delete: false;
}
```

## Notes on Syntax

### Rules version 2

Firestore rules can operate under the old or new syntax: see https://firebase.google.com/docs/firestore/security/get-started#security_rules_version_2.

Fireward only supports version 2, and will automatically include the setting in generated rules.

### Type Mapping

Firestore rules language' primitive types don't map exactly to JavaScript, so Fireward has to convert them when generating TypeScript definitions. In particular:

- `int` and `float` map to TypeScript `number`
- `bool` in rules maps to TS `boolean`
- `latlng` in rules maps to TS `WardGeoPoint` which tries to mimic the Web native type https://firebase.google.com/docs/reference/js/firebase.firestore.GeoPoint.
- `timestamp` maps to `null|WardTimestamp|Date|WardFieldValue`. Snapshots will come in as a `WardTimestamp`, but when writing to the database, you can assign, in addition to a `WardTimestamp` object, a server `timestamp` object (`firebase.firestore.FieldValue.serverTimestamp()`) or a javascript `Date` object. `WardTimestamp` is defined in the generated typescript file, and it is intended to follow the officially defined interface: https://firebase.google.com/docs/reference/node/firebase.firestore.Timestamp.html.

### Unions

Union types are supported. Intersections are not (yet). The usage is simple and demonstrated in the basic example above.

### Lists

Firestore lists are supported and transpile to arrays in TS. The syntax is `MyType[]`. The type is not validated in Firestore.

_Note:_ the syntax `MyType[n]` will continue to work for some time, but it is being phased out. Please use the tuple syntax.

### Tuples

The tuple syntax is very similar to TS.

- Any supported type can be an element of the tuple.
- To make an element optional, suffix it with a question mark.

Example: `[string, 'hello', 123, int?, (string | MyType)?]`

The above requires the first three elements present, but the last two are optional.

### Optional Types and `null`

Unlike in Firebase Realitime Database, optional types differ from `null`s. Optional types are indicated with a `?` before the colon in objects, e.g. `{phone?: string}`, or after the type name in tuples. _Warning_: if you are relying on TypeScript, an optional type will allow you to define keys with value `undefined`, which Firestore may reject as an error. Firestore has no equivalent to the JavaScript `undefined`.

### `readonly` Types

Fireward allows you to declare properties as `readonly`, as in the example above. A `readonly` property will permit being written to once, rejecting subsequent writes. By design, the update will also be permitted in situations where the previous value is `null` or optional _and_ absent.

_Note_: `readonly` used to only work on primitive types. Now it works for nested objects as well, thanks to the firestore [MapDiff feature](https://firebase.google.com/docs/reference/rules/rules.MapDiff).

### Type validation Expressions

Each type definition, including inline and nested objects, can have custom validations _at the end._

- The syntax is the same as in route conditions: `allow method1, method2: if <condition expr>`. `if` is optional.
- Allowed methods are `create`, `update`, `delete`, and `write`.
- `write` is simply a shorthand for all the other ones.
- Automatic variables `data` and `prev` refer to incoming data and previously stored data _for this type_ respectively.
- `data` will be null on deletes, and `prev` will be null on creates.
- Custom validation expressions are combined with other checks (route conditions and type checks) using the logical AND operator. If either one fails, all fail.
- Multiple expressions can coexist for the same request method and will combine using the logical AND, as above.

_Note:_ if a validation is absent for a method and type, it will pass. For example, if you have create and delete validations, but not an update one, updates will pass validation, unless other conditions (e.g. route-level conditions or variable type validation) prevent it.

See the complete example above.

### Literal Types

Just like the Typescript language, Fireward supports literal types that can be mixed and matched using unions. The supported literal values are `true`, `false`, numbers and strings. For example, the following Fireward line will map to the exact same Typescript code `type SmorgasBoard = "hello" | 'bye' | 123 | 2.5 | false` and can be used to validate routes in Firestore.

### Route Matching, Conditions and Functions

For the exception of assigning a type to a route, the syntax is identical to the Firestore rule language syntax.

### Comments

Line comments are supported with `//`.

### Input/Output Generics

_Note:_ The usage of this feature is optional, though very convenient.

Types that go _into_ the database are different from those that come _out_ of it. For example, a `float` value obtained from the database will become a Typescript `number`, but when you send it to the Firestore client to be saved in the database, its value can be also `firestore.FieldValue.increment()`, which returns a `FieldValue` class, aka Sentinel value. Timestamps are a more complex example of this difference. When Typescript typings are generated, this creates a problem: which Firestore types do we reflect in the Typescript definitions? Fireward deals with this issue by providing types as an optional generic parameter. For example, the following Fireward definition

```
type Person = {
  name: string
  age: int
}
```

generates this Typescript

```
type Person<Types extends FirewardTypes = FirewardTypes> = {
  name: string
  age: Types['number']
}
```

`FirewardTypes` is provided with the generated TS like so `export type FirewardTypes = FirewardInput | FirewardOutput`. `FirewardInput` and `FirewardOutput` are also provided:

```
export type FirewardOutput = /** what you get from DB */ { timestamp: WardTimestamp|null; number: number; };
export type FirewardInput = /** what you send to DB */ { timestamp: WardTimestamp|Date|WardFieldValue; number: number|WardFieldValue; };
```

You can now see the flexibility this provides. If you want to limit your `Person` type only to values that may come from the database, simply pass the corresponding type parameter `type PersonInput = Person<FirewardInput>`. You can also define your own IO types, which will work as long they are assignable to the type that defines _all_ the possible ones--`FirewardTypes`.

### Splitting Across Files

planned but not yet supported
