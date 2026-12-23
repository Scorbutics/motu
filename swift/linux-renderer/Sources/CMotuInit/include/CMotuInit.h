#ifndef MOTU_INIT_H
#define MOTU_INIT_H
/// `Class()` for a class known only by its type: NSObject's `init()`, as the class overrides it. On iOS
/// SwiftUI does this through Objective-C (`[[Class alloc] init]`); Swift refuses it, since `init()` is not
/// `required`, though every NSObject has it in its method table, where Swift's own runtime looks it up.
/// Returns the object, owned (+1).
void *_Nonnull motu_nsobject_make(const void *_Nonnull metadata);

/// A new object of a Swift class that has no stored properties, retained once.
void * _Nonnull motu_empty_object_make(const void * _Nonnull metadata);

#endif
